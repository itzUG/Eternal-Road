/**
 * input.js — Input Handler
 * Unified touch + keyboard + optional gamepad input.
 * Maps to Engine.setInput() and Bridge.sendDrive().
 * Designed for portrait+landscape Android/iOS/iPad WebViews.
 */

const Input = (() => {

  let _onInput  = null;  // (action, active) => void
  let _driveType = 0;
  let _gameSpeed = 280;

  /* Track which buttons are pressed */
  const pressed = { forward:false, back:false, left:false, right:false, boost:false };

  /* ── INIT ── */
  function init(onInput, driveType) {
    _onInput   = onInput;
    _driveType = driveType || 0;

    bindDpad();
    bindKeyboard();
    bindGamepad();
  }

  /* ── D-PAD BUTTON BINDINGS ── */
  function bindDpad() {
    const map = {
      'btn-up':    'forward',
      'btn-down':  'back',
      'btn-left':  'left',
      'btn-right': 'right',
      'btn-boost': 'boost',
      'btn-brake': 'back',
    };

    for (const [id, action] of Object.entries(map)) {
      const btn = document.getElementById(id);
      if (!btn) continue;

      /* Touch events for mobile */
      btn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        btn.classList.add('pressed');
        setAction(action, true);
      }, { passive: false });

      btn.addEventListener('touchend', (e) => {
        e.preventDefault();
        btn.classList.remove('pressed');
        setAction(action, false);
      }, { passive: false });

      btn.addEventListener('touchcancel', () => {
        btn.classList.remove('pressed');
        setAction(action, false);
      });

      /* Mouse fallback for desktop dev */
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault();
        btn.classList.add('pressed');
        setAction(action, true);
      });
      btn.addEventListener('mouseup', () => {
        btn.classList.remove('pressed');
        setAction(action, false);
      });
      btn.addEventListener('mouseleave', () => {
        btn.classList.remove('pressed');
        setAction(action, false);
      });
    }
  }

  /* ── KEYBOARD ── */
  function bindKeyboard() {
    const keyMap = {
      'ArrowUp': 'forward', 'KeyW': 'forward',
      'ArrowDown': 'back',  'KeyS': 'back',
      'ArrowLeft': 'left',  'KeyA': 'left',
      'ArrowRight': 'right','KeyD': 'right',
      'Space': 'boost',     'ShiftLeft': 'boost',
    };
    document.addEventListener('keydown', (e) => {
      const action = keyMap[e.code];
      if (action) { e.preventDefault(); setAction(action, true); }
    });
    document.addEventListener('keyup', (e) => {
      const action = keyMap[e.code];
      if (action) { e.preventDefault(); setAction(action, false); }
    });
  }

  /* ── GAMEPAD ── */
  function bindGamepad() {
    let gamepadPollId = null;
    window.addEventListener('gamepadconnected', () => {
      if (!gamepadPollId) gamepadPollId = setInterval(pollGamepad, 50);
    });
    window.addEventListener('gamepaddisconnected', () => {
      clearInterval(gamepadPollId);
      gamepadPollId = null;
      for (const k of Object.keys(pressed)) setAction(k, false);
    });
  }

  function pollGamepad() {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp  = gps[0];
    if (!gp) return;
    const axes = gp.axes;
    const btns = gp.buttons;

    setAction('forward', (btns[12]?.pressed) || axes[1] < -0.5);
    setAction('back',    (btns[13]?.pressed) || axes[1] >  0.5);
    setAction('left',    (btns[14]?.pressed) || axes[0] < -0.5);
    setAction('right',   (btns[15]?.pressed) || axes[0] >  0.5);
    setAction('boost',   (btns[0]?.pressed)  || (btns[7]?.pressed));
  }

  /* ── CORE ACTION DISPATCHER ── */
  function setAction(action, active) {
    if (pressed[action] === active) return;
    pressed[action] = active;
    if (_onInput) _onInput(action, active);
  }

  /* Reset all on blur / visibility change */
  function resetAll() {
    for (const k of Object.keys(pressed)) {
      if (pressed[k]) setAction(k, false);
    }
    /* release all btn visual states */
    document.querySelectorAll('.ctrl-btn,.action-btn').forEach(b => b.classList.remove('pressed'));
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) resetAll();
  });
  window.addEventListener('blur', resetAll);

  function getPressed() { return { ...pressed }; }

  return { init, resetAll, getPressed };

})();