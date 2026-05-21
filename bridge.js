/**
 * bridge.js — Android/iOS WebView Native Bridge
 * 
 * Maps all WebNativeInterface @JavascriptInterface methods from
 * UserMapActivity.kt to safe JS wrappers with fallbacks for
 * browser/dev-mode testing.
 *
 * NON-AR game methods only (as per UserMapActivity non-AR flow).
 */

const Bridge = (() => {

  /* ── detect native interface ── */
  const getNative = () => {
    if (typeof WebNativeInterface !== 'undefined') return WebNativeInterface;
    return (typeof window !== 'undefined' && window.WebNativeInterface) || null;
  };

  const getIOSHandler = () =>
    (typeof window !== 'undefined' &&
     window.webkit &&
     window.webkit.messageHandlers &&
     window.webkit.messageHandlers.jsMessageHandler) || null;

  const isNative = () => getNative() !== null || getIOSHandler() !== null;

  function postToHost(method, payload) {
    const hasPayload = arguments.length > 1;
    const native = getNative();
    if (native && typeof native[method] === 'function') {
      return hasPayload ? native[method](payload) : native[method]();
    }

    const ios = getIOSHandler();
    if (ios) {
      return ios.postMessage(`${method}:${hasPayload ? payload : ""}`);
    }

    return null;
  }

  /* ────────────────────────────────────────────────────────
     DRIVE COMMANDS
     sendDriveCommandsToDevice(csv: string)
     Format expected by toy BLE: "direction,speed,brake"
     e.g. "forward,80,0"  |  "left,60,0"  |  "stop,0,1"
  ──────────────────────────────────────────────────────── */
  let _driveThrottle = null;
  const DRIVE_THROTTLE_MS = 50; // ~20fps command rate

  function sendDrive(command, force = false) {
    if (!force && _driveThrottle) return;
    if (_driveThrottle) clearTimeout(_driveThrottle);
    _driveThrottle = setTimeout(() => { _driveThrottle = null; }, DRIVE_THROTTLE_MS);

    postToHost('sendDriveCommandsToDevice', command);
  }

  /* Build legacy drive CSV from game state */
  function drive(direction, speed, brake) {
    const s = Math.max(0, Math.min(100, Math.round(speed)));
    const b = brake ? 1 : 0;
    sendDrive(`${direction},${s},${b}`);
  }

  const ENGINE_MAPS = {
    road:  { topSpeed: 0.6, topBoostSpeed: 0.6, acceleration: 0.6, braking: 1, rollingDecelartion: 1 },
    vroom: { topSpeed: 1.0, topBoostSpeed: 1.0, acceleration: 1.0, braking: 1, rollingDecelartion: 1 },
  };

  const toyState = {
    speed: 0,
    command: 0,
    readyToJerk: true,
    jerked: false,
    estimatedSpeed: 0,
    serialNo: "",
  };

  function resetToyDriveModel() {
    toyState.speed = 0;
    toyState.command = 0;
    toyState.readyToJerk = true;
    toyState.jerked = false;
    toyState.estimatedSpeed = 0;
  }

  function getCommandForSpeed(inputS, commandSpeedA) {
    const commandSpeedB = 1.0 - commandSpeedA;
    const imaginary = commandSpeedB * commandSpeedB + 4 * commandSpeedA * Math.abs(inputS);
    const rootUnsigned = (Math.sqrt(imaginary) - commandSpeedB) / 2 / commandSpeedA;
    if (inputS > 0.01 || inputS < -0.01) return (rootUnsigned * inputS) / Math.abs(inputS);
    return 0.0;
  }

  function buildToyMotorCommand(input, engine, deltaMs) {
    const joystickDeadGap = 0.2;
    const commandSpeedA = 0.6;
    const speedProjectionK = 3;
    const turnPowerFactor = 0.1;
    const deltaTime = Math.max(0.001, deltaMs / 1000);

    let commandEstimated = getCommandForSpeed(toyState.estimatedSpeed, commandSpeedA);
    const deltaEstimated = toyState.command - commandEstimated;
    toyState.estimatedSpeed += speedProjectionK * deltaEstimated * deltaTime;
    toyState.estimatedSpeed = Math.max(-1, Math.min(1, toyState.estimatedSpeed));
    commandEstimated = getCommandForSpeed(toyState.estimatedSpeed, commandSpeedA);

    let commandSetpoint = 0.0;
    if (input.driveInput >= joystickDeadGap) {
      commandSetpoint = getCommandForSpeed(
        (0.75 * engine.topSpeed * (input.driveInput - joystickDeadGap)) / (1.0 - joystickDeadGap),
        commandSpeedA
      );
    } else if (input.driveInput <= -joystickDeadGap) {
      commandSetpoint = getCommandForSpeed(
        (0.75 * engine.topSpeed * (input.driveInput + joystickDeadGap)) / (1.0 - joystickDeadGap),
        commandSpeedA
      );
    }

    if (input.boostInput) commandSetpoint = getCommandForSpeed(engine.topBoostSpeed, commandSpeedA);

    let availableAcc = 0;
    if (commandSetpoint > 0) {
      availableAcc = commandEstimated < commandSetpoint - 0.2
        ? (1.0 - commandEstimated) * Math.sqrt(engine.acceleration)
        : commandSetpoint - commandEstimated;
    } else if (commandSetpoint < 0) {
      availableAcc = commandEstimated > commandSetpoint + 0.2
        ? (-1.0 - commandEstimated) * Math.sqrt(engine.acceleration)
        : commandSetpoint - commandEstimated;
    } else {
      const rollingError = -commandEstimated;
      availableAcc = Math.abs(rollingError) > engine.rollingDecelartion
        ? (rollingError * engine.rollingDecelartion) / Math.abs(rollingError)
        : rollingError;
    }

    if (input.brakeInput) {
      if (commandEstimated > 0.1) availableAcc = (-1.0 - commandEstimated) * engine.braking;
      else if (commandEstimated < -0.1) availableAcc = (1.0 - commandEstimated) * engine.braking;
      else availableAcc = -commandEstimated;
    }

    toyState.command = Math.max(-1, Math.min(1, commandEstimated + availableAcc));
    toyState.speed = Math.abs(toyState.estimatedSpeed) < 0.01 ? 0 : toyState.estimatedSpeed;

    if (toyState.speed === 0 && input.driveInput === 0) {
      toyState.readyToJerk = true;
    } else if (toyState.speed === 0 && toyState.readyToJerk) {
      toyState.jerked = false;
      toyState.readyToJerk = false;
    }

    const turn = Math.max(-1, Math.min(1, input.turnInput));
    let turnWeight = (1.0 - Math.abs(toyState.command)) * turnPowerFactor;
    turnWeight *= Math.abs(turn);

    const dCD = { rear: 0, front: 0, turn: 0, headlight: input.headlightInput ? 1 : 0 };
    if (toyState.command < 0) dCD.rear = parseInt(171.0 + (toyState.command - turnWeight) * 70.0, 10);
    else if (toyState.command > 0) dCD.rear = parseInt(30.0 + (toyState.command + turnWeight) * 70.0, 10);

    if (!toyState.jerked && dCD.rear !== 0) {
      dCD.rear = dCD.rear < 100 ? 100 : 101;
      toyState.jerked = true;
    }

    if (turn < -0.01) dCD.turn = parseInt(201.0 + turn * 88.0, 10);
    else if (turn > 0.01) dCD.turn = parseInt(turn * 88.0, 10);

    return {
      commandToSend: `${dCD.rear},${dCD.front},${dCD.turn},${dCD.headlight}`,
      showSpeed: parseInt(Math.abs(toyState.speed * 120), 10),
    };
  }

  function buildDriveModelInput(acc, dir, rBreak, fBreak, headlight, boost) {
    return {
      rearBreak: !!rBreak,
      frontBreak: !!fBreak,
      brakeInput: !!rBreak,
      driveInput: Math.max(-1, Math.min(1, acc / 100)),
      turnInput: Math.max(-1, Math.min(1, dir / 100)),
      rotationInput: 0,
      boostInput: !!boost,
      headlightInput: headlight !== false,
      indicatorState: 0,
      walkingMode: false,
    };
  }

  function driveToy(acc, dir, rBreak, fBreak, headlight, deltaMs, engineName, boost) {
    const engine = ENGINE_MAPS[engineName || 'road'] || ENGINE_MAPS.road;
    const input = buildDriveModelInput(acc, dir, rBreak, fBreak, headlight, boost);
    const obj = buildToyMotorCommand(input, engine, deltaMs || DRIVE_THROTTLE_MS);
    sendDrive(obj.commandToSend);
    return obj;
  }

  function stopToy() {
    resetToyDriveModel();
    sendDrive('0,0,0,1', true);
  }

  /* ────────────────────────────────────────────────────────
     GAME LIFECYCLE
  ──────────────────────────────────────────────────────── */
  function onGameLoaded() {
    postToHost('onGameLoaded');
  }

  function onExitGame() {
    if (isNative()) {
      postToHost('onExitGame');
    } else {
      window.history.back();
    }
  }

  /* ────────────────────────────────────────────────────────
     TASK RESULT
     isCompleted: "true" | "false"
  ──────────────────────────────────────────────────────── */
  function sendTaskResult(isCompleted) {
    postToHost('onTaskResult', isCompleted ? "true" : "false");
  }

  /* ────────────────────────────────────────────────────────
     IAP / GEMS
  ──────────────────────────────────────────────────────── */
  function showGemPacks() {
    const native = getNative();
    if (native && native.showGemPacks) {
      native.showGemPacks();
    } else {
      console.debug('[Bridge] showGemPacks — no native');
    }
  }

  /* ────────────────────────────────────────────────────────
     READ-ONLY GETTERS
  ──────────────────────────────────────────────────────── */
  function getAccessToken() {
    const native = getNative();
    if (native && native.getAccessToken) return native.getAccessToken() || "";
    return "";
  }

  function getToyName() {
    const native = getNative();
    if (native && native.getToyName) return native.getToyName() || "TOY-01";
    return "TOY-01";
  }

  function getToySerialNumber() {
    const native = getNative();
    if (native && native.getToySerialNumber) return native.getToySerialNumber() || "";
    return toyState.serialNo || getCookie('toy_serial_number') || "";
  }

  /* ────────────────────────────────────────────────────────
     COOKIE / CONTEXT HELPERS
     Read cookies set by UserMapActivity.showWebView()
  ──────────────────────────────────────────────────────── */
  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }

  function getGameSessionId() { return getCookie('game_session_id') || ""; }
  function getToyId()         { return getCookie('toy_id') || ""; }
  function getDriveType()     { return parseInt(getCookie('drive_type') || "0", 10); }
  function getUserData()      {
    try { return JSON.parse(getCookie('user') || '{}'); }
    catch { return {}; }
  }
  function getTaskData()      {
    try { return JSON.parse(getCookie('task') || '{}'); }
    catch { return {}; }
  }

  /* ────────────────────────────────────────────────────────
     DIRECTION HELPERS
     Maps game d-pad to BLE command strings
     Drive type 0 = tank/differential (left/right motors)
     Drive type 1 = standard (steering + throttle)
  ──────────────────────────────────────────────────────── */
  const DRIVE_TYPE_TANK     = 0;
  const DRIVE_TYPE_STANDARD = 1;

  function buildDriveCommand(action, speed, driveType) {
    if (driveType === DRIVE_TYPE_STANDARD) {
      switch (action) {
        case 'forward': return `forward,${speed},0`;
        case 'back':    return `backward,${speed},0`;
        case 'left':    return `left,${speed},0`;
        case 'right':   return `right,${speed},0`;
        case 'stop':    return `stop,0,1`;
        default:        return `stop,0,1`;
      }
    } else {
      // tank: L/R motor CSV
      switch (action) {
        case 'forward': return `${speed},${speed},0`;
        case 'back':    return `-${speed},-${speed},0`;
        case 'left':    return `${Math.round(speed*0.2)},${speed},0`;
        case 'right':   return `${speed},${Math.round(speed*0.2)},0`;
        case 'stop':    return `0,0,1`;
        default:        return `0,0,1`;
      }
    }
  }

  /* ────────────────────────────────────────────────────────
     CALLBACKS (set by game engine)
  ──────────────────────────────────────────────────────── */
  const _callbacks = {
    onBatteryUpdate:      null,  // (pct: number) => void
    onSignalUpdate:       null,  // (dbm: number) => void
    onConnectionUpdate:   null,  // (connected: bool) => void
    onIapSuccess:         null,
    onIapFailure:         null,
  };

  function on(event, fn) { _callbacks[event] = fn; }

  /* Called by Android via evaluateJavascript */
  window.batteryPercentageReceived = (pct) => {
    if (_callbacks.onBatteryUpdate) _callbacks.onBatteryUpdate(parseInt(pct, 10));
  };
  window.signalStrengthReceived = (dbm) => {
    if (_callbacks.onSignalUpdate) _callbacks.onSignalUpdate(parseInt(dbm, 10));
  };
  window.deviceConnectionUpdated = (status) => {
    const connected = status === "true";
    if (_callbacks.onConnectionUpdate) _callbacks.onConnectionUpdate(connected);
  };
  window.inAppPurchaseSuccessful = () => {
    if (_callbacks.onIapSuccess) _callbacks.onIapSuccess();
  };
  window.inAppPurchaseFailed = () => {
    if (_callbacks.onIapFailure) _callbacks.onIapFailure();
  };
  window.initForData = (toySerialNumber) => {
    toyState.serialNo = toySerialNumber || "";
    resetToyDriveModel();
    if (_callbacks.onConnectionUpdate) _callbacks.onConnectionUpdate(!!toySerialNumber);
  };

  /* ── public API ── */
  return {
    isNative,
    drive,
    sendDrive,
    driveToy,
    stopToy,
    resetToyDriveModel,
    buildDriveCommand,
    onGameLoaded,
    onExitGame,
    sendTaskResult,
    showGemPacks,
    getAccessToken,
    getToyName,
    getToySerialNumber,
    getGameSessionId,
    getToyId,
    getDriveType,
    getUserData,
    getTaskData,
    getCookie,
    on,
    DRIVE_TYPE_TANK,
    DRIVE_TYPE_STANDARD,
  };
})();
