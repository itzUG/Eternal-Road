/**
 * main.js — Game Orchestrator
 * Wires together: Engine, UI, Bridge, Input
 * Entry point. Called after all scripts load.
 */

(function() {
  'use strict';

  /* ── minimap timer ── */
  let minimapTimer = 0;

  /* ── drive command rate limiter ── */
  let driveTimer = 0;
  const DRIVE_INTERVAL = 0.06;

  /* ── current drive type from cookie ── */
  const driveType = Bridge.getDriveType();

  /* ─────────────────────────────────────────
     BOOTSTRAP
  ───────────────────────────────────────── */
  function bootstrap() {
    /* 1. Init UI */
    UI.init();
    UI.setWorldInfo(WORLDS[0]);
    UI.setWeather('clear', WEATHER_CONFIGS['clear']);
    UI.setToyConnected(false, Bridge.getToyName());

    /* 2. Init Engine */
    const canvas    = document.getElementById('road-canvas');
    const rainCv    = document.getElementById('rain-canvas');
    Engine.init(canvas, rainCv);

    /* 3. Wire engine events → UI */
    Engine.on('onScoreUpdate',   (score) => UI.setScore(score));
    Engine.on('onSpeedUpdate',   (speed) => UI.setSpeed(speed));
    Engine.on('onFuelUpdate',    (fuel)  => UI.setFuel(fuel));
    Engine.on('onShieldUpdate',  (shield)=> { UI.setShield(shield); UI.notify('SHIELD HIT!', 'bad'); });
    Engine.on('onWeatherChange', (name, cfg) => { UI.setWeather(name, cfg); });
    Engine.on('onWorldChange',   (idx, world) => { UI.setWorldInfo(world); });

    Engine.on('onTransition', (nextIdx, nextWorld) => {
      Engine.setPaused(true);
      UI.showTransition(nextIdx, nextWorld, () => {
        Engine.applyWorldChange(nextIdx);
        Engine.setPaused(false);
        UI.notify(`ENTERING ${nextWorld.name}`, 'good');
      });
    });

    /* 4. Wire input → Engine → Bridge */
    Input.init((action, active) => {
      Engine.setInput(action, active);
    }, driveType);

    /* 5. Wire Bridge callbacks → UI/Engine */
    Bridge.on('onBatteryUpdate', (pct) => {
      Engine.setToyBattery(pct);
      UI.setToyBattery(pct);
    });
    Bridge.on('onSignalUpdate', (dbm) => {
      Engine.setToySignal(dbm);
      UI.setToySignal(dbm);
    });
    Bridge.on('onConnectionUpdate', (connected) => {
      Engine.setToyConnected(connected);
      UI.setToyConnected(connected, Bridge.getToyName());
      UI.notify(connected ? 'TOY CONNECTED' : 'TOY DISCONNECTED', connected ? 'good' : 'warn');
    });
    Bridge.on('onIapSuccess', () => {
      UI.notify('GEMS ADDED! ✦', 'good');
    });
    Bridge.on('onIapFailure', () => {
      UI.notify('PURCHASE FAILED', 'bad');
    });

    /* 6. Pause / resume button */
    const pauseBtn = document.getElementById('pause-btn');
    if (pauseBtn) {
      const handler = (e) => {
        e.preventDefault();
        togglePause();
      };
      pauseBtn.addEventListener('click', handler);
      pauseBtn.addEventListener('touchend', handler);
    }

    /* 7. Exit button */
    const exitBtn = document.getElementById('exit-btn');
    if (exitBtn) {
      const handler = (e) => {
        e.preventDefault();
        exitGame();
      };
      exitBtn.addEventListener('click', handler);
      exitBtn.addEventListener('touchend', handler);
    }

    /* 8. Show start screen then begin */
    UI.showStartScreen(() => {
      Engine.start();
      startUpdateLoop();
      Bridge.onGameLoaded();
      UI.notify('ROAD ETERNAL — DRIVE!', 'good');
    });
  }

  /* ─────────────────────────────────────────
     UPDATE LOOP (HUD + minimap + drive commands)
     Runs at ~30fps via rAF outside engine
  ───────────────────────────────────────── */
  let lastHudT = 0;
  function startUpdateLoop() {
    function tick(now) {
      const dt = Math.min((now - lastHudT) / 1000, 0.1);
      lastHudT = now;

      sendDriveCommands(dt);
      updateMinimap(dt);

      requestAnimationFrame(tick);
    }
    lastHudT = performance.now();
    requestAnimationFrame(tick);
  }

  /* ─────────────────────────────────────────
     DRIVE COMMAND SENDER
     Throttled dispatch to toy via Bridge
  ───────────────────────────────────────── */
  function sendDriveCommands(dt) {
    driveTimer += dt;
    if (driveTimer < DRIVE_INTERVAL) return;
    driveTimer = 0;

    const inp   = Engine.getState().driveInput;
    const speed = Engine.getState().speed;
    const normalizedSpeed = Math.round((speed / 600) * 100);

    let action = 'stop';
    if (inp.forward && inp.left)       action = 'left';
    else if (inp.forward && inp.right) action = 'right';
    else if (inp.forward)              action = 'forward';
    else if (inp.back)                 action = 'back';
    else if (inp.left)                 action = 'left';
    else if (inp.right)                action = 'right';

    const csv = Bridge.buildDriveCommand(action, normalizedSpeed, driveType);
    Bridge.sendDrive(csv);
  }

  /* ─────────────────────────────────────────
     MINIMAP
  ───────────────────────────────────────── */
  function updateMinimap(dt) {
    minimapTimer += dt;
    if (minimapTimer < 0.1) return;
    minimapTimer = 0;
    UI.drawMinimap(Engine.getState(), WORLDS);
  }

  /* ─────────────────────────────────────────
     PAUSE / RESUME
  ───────────────────────────────────────── */
  let _paused = false;
  function togglePause() {
    _paused = !_paused;
    Engine.setPaused(_paused);
    const btn = document.getElementById('pause-btn');
    if (btn) btn.textContent = _paused ? '▶' : '⏸';
    if (_paused) {
      Input.resetAll();
      Bridge.sendDrive('stop,0,1');
      UI.notify('PAUSED', 'warn');
    } else {
      UI.notify('RESUME', 'good');
    }
  }

  /* ─────────────────────────────────────────
     EXIT
  ───────────────────────────────────────── */
  function exitGame() {
    Engine.stop();
    Input.resetAll();
    Bridge.sendDrive('stop,0,1');
    Bridge.sendTaskResult(false);
    Bridge.onExitGame();
  }

  /* ─────────────────────────────────────────
     ANDROID PAGE VISIBILITY
     Stop sending drive commands when app backgrounds
  ───────────────────────────────────────── */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      Engine.setPaused(true);
      Bridge.sendDrive('stop,0,1');
    } else {
      Engine.setPaused(false);
    }
  });

  /* ─────────────────────────────────────────
     START
  ───────────────────────────────────────── */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }

})();