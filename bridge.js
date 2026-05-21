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
  const getNative = () =>
    (typeof window !== 'undefined' && window.WebNativeInterface) || null;

  const isNative = () => getNative() !== null;

  /* ────────────────────────────────────────────────────────
     DRIVE COMMANDS
     sendDriveCommandsToDevice(csv: string)
     Format expected by toy BLE: "direction,speed,brake"
     e.g. "forward,80,0"  |  "left,60,0"  |  "stop,0,1"
  ──────────────────────────────────────────────────────── */
  let _driveThrottle = null;
  const DRIVE_THROTTLE_MS = 50; // ~20fps command rate

  function sendDrive(csv) {
    if (_driveThrottle) return;
    _driveThrottle = setTimeout(() => { _driveThrottle = null; }, DRIVE_THROTTLE_MS);

    const native = getNative();
    if (native && native.sendDriveCommandsToDevice) {
      native.sendDriveCommandsToDevice(csv);
    } else {
      // Dev fallback: log
      // console.debug('[Bridge] drive:', csv);
    }
  }

  /* Build drive CSV from game state */
  function drive(direction, speed, brake) {
    const s = Math.max(0, Math.min(100, Math.round(speed)));
    const b = brake ? 1 : 0;
    sendDrive(`${direction},${s},${b}`);
  }

  /* ────────────────────────────────────────────────────────
     GAME LIFECYCLE
  ──────────────────────────────────────────────────────── */
  function onGameLoaded() {
    const native = getNative();
    if (native && native.onGameLoaded) {
      native.onGameLoaded();
    }
  }

  function onExitGame() {
    const native = getNative();
    if (native && native.onExitGame) {
      native.onExitGame();
    } else {
      window.history.back();
    }
  }

  /* ────────────────────────────────────────────────────────
     TASK RESULT
     isCompleted: "true" | "false"
  ──────────────────────────────────────────────────────── */
  function sendTaskResult(isCompleted) {
    const native = getNative();
    if (native && native.onTaskResult) {
      native.onTaskResult(isCompleted ? "true" : "false");
    }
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
    return "";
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
    console.debug('[Bridge] initForData received:', toySerialNumber);
  };

  /* ── public API ── */
  return {
    isNative,
    drive,
    sendDrive,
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