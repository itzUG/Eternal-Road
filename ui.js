/**
 * ui.js — HUD Controller & Screen Manager
 * Handles: HUD updates, world transition screen, weather labels,
 *          toy status, notifications, world color CSS vars.
 */

const UI = (() => {

  /* ── cached DOM refs ── */
  const el = {};
  let _toyName = 'TOY-01';

  function init() {
    const ids = [
      'speed-val','world-name','world-phase','score-val',
      'fuel-fill','shield-fill','toy-dot','toy-battery','toy-signal',
      'weather-icon','weather-label','hud-weather',
      'transition-screen','trans-world-num','trans-world-name','trans-sub',
      'trans-bar-fill','trans-tap',
      'start-screen','start-btn',
      'notif-area','minimap','world-flash','rain-canvas',
    ];
    for (const id of ids) { el[id] = document.getElementById(id); }

    // World pip colors from start screen
    el['worlds-preview'] = document.querySelector('.worlds-preview');
    buildWorldPips();

    // Transition screen close on tap
    if (el['transition-screen']) {
      el['transition-screen'].addEventListener('click', onTransitionTap);
      el['transition-screen'].addEventListener('touchend', onTransitionTap);
    }
  }

  function buildWorldPips() {
    const wrap = el['worlds-preview'];
    if (!wrap) return;
    wrap.innerHTML = '';
    for (const w of WORLDS) {
      const pip = document.createElement('div');
      pip.className = 'world-pip';
      pip.style.background = w.pipColor;
      pip.title = w.name;
      wrap.appendChild(pip);
    }
  }

  /* ── CSS variable injection for world theme ── */
  function applyWorldTheme(world) {
    const root = document.documentElement.style;
    root.setProperty('--world-primary',   world.colors.primary);
    root.setProperty('--world-secondary', world.colors.secondary);
    root.setProperty('--world-accent',    world.colors.accent);
    root.setProperty('--world-sky-top',   world.colors.skyTop);
    root.setProperty('--world-sky-bot',   world.colors.skyBot);
    root.setProperty('--world-road-l',    world.colors.roadL);
    root.setProperty('--world-road-r',    world.colors.roadR);
    root.setProperty('--world-stripe',    world.colors.stripe);
    root.setProperty('--world-star',      world.colors.star);
    root.setProperty('--hud-brd',         hexToRgba(world.colors.primary, 0.25));
    root.setProperty('--hud-glow',        `0 0 12px ${hexToRgba(world.colors.primary, 0.4)}`);
  }

  /* ── HUD UPDATES ── */
  function setSpeed(speed) {
    if (!el['speed-val']) return;
    el['speed-val'].textContent = speed;
  }

  function setScore(score) {
    if (!el['score-val']) return;
    el['score-val'].textContent = score.toLocaleString();
  }

  function setWorldInfo(world) {
    if (el['world-name'])  el['world-name'].textContent  = world.name;
    if (el['world-phase']) el['world-phase'].textContent = world.phase;
    applyWorldTheme(world);
  }

  function setFuel(pct) {
    if (!el['fuel-fill']) return;
    el['fuel-fill'].style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
    el['fuel-fill'].style.background = pct < 25
      ? 'linear-gradient(90deg,#ff3cac,#880022)'
      : 'linear-gradient(90deg,#00ffe5,#00b8a0)';
  }

  function setShield(pct) {
    if (!el['shield-fill']) return;
    el['shield-fill'].style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';
  }

  /* ── TOY STATUS ── */
  function setToyConnected(connected, toyName) {
    if (toyName) _toyName = toyName;
    const dot = el['toy-dot'];
    if (dot) dot.className = 'toy-dot' + (connected ? ' connected' : '');
  }

  function setToyBattery(pct) {
    if (!el['toy-battery']) return;
    if (pct === null || pct === undefined) {
      el['toy-battery'].textContent = '';
      return;
    }
    const icon = pct > 60 ? '🔋' : pct > 25 ? '🪫' : '⚠';
    el['toy-battery'].textContent = `${icon} ${pct}%`;
  }

  function setToySignal(dbm) {
    if (!el['toy-signal']) return;
    if (dbm === null || dbm === undefined) {
      el['toy-signal'].textContent = '';
      return;
    }
    const bars = dbm > -60 ? '▊▊▊' : dbm > -75 ? '▊▊▁' : '▊▁▁';
    el['toy-signal'].textContent = bars;
  }

  /* ── WEATHER DISPLAY ── */
  function setWeather(name, cfg) {
    if (el['weather-icon'])  el['weather-icon'].textContent  = cfg.icon;
    if (el['weather-label']) el['weather-label'].textContent = cfg.label;
    if (el['rain-canvas']) {
      el['rain-canvas'].classList.toggle('active', cfg.rainIntensity > 0);
    }
  }

  /* ── WORLD TRANSITION SCREEN ── */
  let _onTransitionComplete = null;

  function showTransition(worldIdx, world, onComplete) {
    _onTransitionComplete = onComplete;
    const s = el['transition-screen'];
    if (!s) { if (onComplete) onComplete(); return; }

    if (el['trans-world-num'])  el['trans-world-num'].textContent  = `WORLD ${worldIdx + 1} OF ${WORLDS.length}`;
    if (el['trans-world-name']) el['trans-world-name'].textContent = world.name;
    if (el['trans-sub'])        el['trans-sub'].textContent        = world.subtitle;
    if (el['trans-tap'])        el['trans-tap'].textContent        = '— TAP TO CONTINUE —';

    applyWorldTheme(world);
    s.classList.add('visible');

    /* Animate progress bar */
    const bar = el['trans-bar-fill'];
    if (bar) {
      bar.style.width = '0%';
      setTimeout(() => { bar.style.width = '100%'; }, 60);
    }

    /* Auto-advance after 3.5s */
    setTimeout(() => {
      if (el['trans-tap']) el['trans-tap'].textContent = '— TAP TO CONTINUE —';
    }, 2800);
  }

  function onTransitionTap() {
    const s = el['transition-screen'];
    if (!s || !s.classList.contains('visible')) return;
    s.classList.remove('visible');
    if (_onTransitionComplete) {
      _onTransitionComplete();
      _onTransitionComplete = null;
    }
  }

  /* ── START SCREEN ── */
  function showStartScreen(onStart) {
    const s = el['start-screen'];
    if (s) s.classList.remove('hidden');
    const btn = el['start-btn'];
    if (btn) {
      const handler = () => {
        btn.removeEventListener('click', handler);
        btn.removeEventListener('touchend', handler);
        hideStartScreen();
        if (onStart) onStart();
      };
      btn.addEventListener('click', handler);
      btn.addEventListener('touchend', handler);
    }
  }

  function hideStartScreen() {
    const s = el['start-screen'];
    if (s) s.classList.add('hidden');
  }

  /* ── NOTIFICATIONS ── */
  function notify(text, type = 'good', duration = 2400) {
    const area = el['notif-area'];
    if (!area) return;
    const div = document.createElement('div');
    div.className = `notif ${type}`;
    div.textContent = text;
    area.appendChild(div);
    setTimeout(() => { div.style.opacity = '1'; }, 10);
    setTimeout(() => { div.remove(); }, duration);
  }

  /* ── MINIMAP ── */
  function drawMinimap(state, worlds) {
    const cv = el['minimap'];
    if (!cv) return;
    const mc = cv.getContext('2d');
    if (!mc) return;
    const S = cv.offsetWidth;
    cv.width  = S;
    cv.height = S;
    const R = S / 2;

    /* Background */
    mc.clearRect(0, 0, S, S);
    mc.beginPath();
    mc.arc(R, R, R, 0, Math.PI*2);
    mc.fillStyle = 'rgba(0,5,20,0.85)';
    mc.fill();

    /* World progress ring */
    const worldPct = Math.min(1, state.worldDist / (worlds[state.worldIdx].distanceToNext || 1));
    mc.beginPath();
    mc.arc(R, R, R - 4, -Math.PI/2, -Math.PI/2 + worldPct * Math.PI*2);
    mc.strokeStyle = worlds[state.worldIdx].colors.primary;
    mc.lineWidth   = 3;
    mc.stroke();

    /* Car dot */
    mc.beginPath();
    mc.arc(R + state.carLane * (R * 0.3), R * 1.1, 3, 0, Math.PI*2);
    mc.fillStyle = '#fff';
    mc.fill();

    /* Obstacles */
    for (const o of state.obstacles) {
      if (o.z < 0.1) continue;
      const ox = R + o.lane * (R * 0.3);
      const oy = R * 1.1 - (1 - o.z) * R * 1.5;
      mc.beginPath();
      mc.arc(ox, oy, 2, 0, Math.PI*2);
      mc.fillStyle = worlds[state.worldIdx].colors.secondary;
      mc.fill();
    }
  }

  /* ── UTILS ── */
  function hexToRgba(hex, alpha) {
    if (!hex) return `rgba(255,255,255,${alpha})`;
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  return {
    init, setSpeed, setScore, setWorldInfo, setFuel, setShield,
    setToyConnected, setToyBattery, setToySignal, setWeather,
    showTransition, showStartScreen, hideStartScreen,
    notify, drawMinimap, applyWorldTheme,
  };

})();