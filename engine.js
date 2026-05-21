/**
 * engine.js — Mirana Endless Road Core Engine
 * Pure canvas 2D rendering. No framework dependencies.
 * Handles: road perspective, world rendering, weather, obstacles, score.
 */

const Engine = (() => {

  /* ── State ── */
  let canvas, ctx, rainCanvas, rainCtx;
  let W, H, dpr;
  let running = false;
  let paused  = false;
  let raf     = null;
  let lastT   = 0;

  /* ── Game State ── */
  const state = {
    score:          0,
    speed:          0,          // px/s
    speedTarget:    0,
    worldIdx:       0,
    worldDist:      0,          // distance in this world
    totalDist:      0,
    fuel:           100,
    shield:         85,
    weather:        'clear',
    weatherIdx:     0,
    weatherTimer:   0,
    weatherDur:     30,         // seconds per weather phase
    toyConnected:   false,
    toyBattery:     null,
    toySignal:      null,
    driveInput:     { forward:false, back:false, left:false, right:false, boost:false },
    carLane:        0,          // -1 left, 0 center, 1 right
    carX:           0,          // screen x (set on resize)
    laneChangeT:    0,
    particles:      [],
    stars:          [],
    buildings:      [],
    trees:          [],
    mountains:      [],
    obstacles:      [],
    collectibles:   [],
    rainDrops:      [],
    scoreFlashes:   [],
    worldTransiting: false,
  };

  /* ── Road constants ── */
  const ROAD = {
    LANES:    3,
    vanishY:  0,  // set in resize
    vanishX:  0,
    horizonY: 0,
    roadWBot: 0,  // road width at bottom
    roadWTop: 0,  // road width at horizon
  };

  let world  = null;   // current WORLDS[state.worldIdx]
  let wCfg   = null;   // current WEATHER_CONFIGS[state.weather]

  /* ── Callbacks ── */
  const callbacks = {
    onScoreUpdate:   null,
    onSpeedUpdate:   null,
    onWorldChange:   null,
    onWeatherChange: null,
    onFuelUpdate:    null,
    onShieldUpdate:  null,
    onGameOver:      null,
    onTransition:    null,
  };
  function on(ev, fn) { callbacks[ev] = fn; }
  function emit(ev, ...args) { if (callbacks[ev]) callbacks[ev](...args); }

  /* ────────────────────────────────────────────
     INIT
  ──────────────────────────────────────────── */
  function init(mainCanvas, rainCv) {
    canvas    = mainCanvas;
    rainCanvas = rainCv;
    ctx       = canvas.getContext('2d');
    rainCtx   = rainCanvas.getContext('2d');
    world     = WORLDS[0];
    wCfg      = WEATHER_CONFIGS['clear'];
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', () => setTimeout(resize, 200));
    buildStars();
    spawnBuildings();
    spawnTrees();
    spawnMountains();
    state.speed       = world.speedBase;
    state.speedTarget = world.speedBase;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width      = W * dpr;
    canvas.height     = H * dpr;
    canvas.style.width  = W + 'px';
    canvas.style.height = H + 'px';
    rainCanvas.width  = W * dpr;
    rainCanvas.height = H * dpr;
    rainCanvas.style.width  = W + 'px';
    rainCanvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    rainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ROAD.vanishX  = W / 2;
    ROAD.vanishY  = H * 0.36;
    ROAD.horizonY = H * 0.38;
    ROAD.roadWBot = W * 0.82;
    ROAD.roadWTop = W * 0.05;
    state.carX    = W / 2;
  }

  /* ────────────────────────────────────────────
     SCENE BUILDERS
  ──────────────────────────────────────────── */
  function buildStars() {
    state.stars = [];
    for (let i = 0; i < 180; i++) {
      state.stars.push({
        x: Math.random() * 1000,
        y: Math.random() * (ROAD.vanishY * 0.95),
        r: Math.random() * 1.2 + 0.3,
        a: Math.random(),
        twinkle: Math.random() * Math.PI * 2,
        speed: Math.random() * 0.4 + 0.2,
      });
    }
  }

  function spawnBuildings() {
    state.buildings = [];
    if (!world.buildings) return;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 12; i++) {
        state.buildings.push({
          side,
          z: Math.random(),          // 0 near, 1 far
          w: Math.random() * 80 + 30,
          h: Math.random() * 200 + 60,
          color: world.colors.buildingColors[
            Math.floor(Math.random() * world.colors.buildingColors.length)
          ] || '#111',
          windowRows: Math.floor(Math.random() * 6 + 2),
          windowCols: Math.floor(Math.random() * 4 + 1),
          offset: Math.random() * 600,
        });
      }
    }
    state.buildings.sort((a, b) => b.z - a.z);
  }

  function spawnMountains() {
    state.mountains = [];
    if (!world.mountains) return;
    for (let i = 0; i < 8; i++) {
      state.mountains.push({
        x: (i / 7) * 1.2 - 0.1,
        w: Math.random() * 0.18 + 0.10,
        h: Math.random() * 0.12 + 0.08,
        color: darken(world.colors.skyBot, 0.6),
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  function spawnTrees() {
    state.trees = [];
    if (!world.trees) return;
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 14; i++) {
        state.trees.push({
          side,
          z: Math.random(),
          offset: Math.random() * 500,
          scale: Math.random() * 0.5 + 0.5,
        });
      }
    }
    state.trees.sort((a, b) => b.z - a.z);
  }

  function spawnObstacle() {
    const lane = Math.floor(Math.random() * 3) - 1;
    state.obstacles.push({
      lane,
      z: 0.02,  // start far
      speed: 0.4 + Math.random() * 0.3,
      type: world.obstacles[Math.floor(Math.random() * world.obstacles.length)],
      hit: false,
    });
  }

  function spawnCollectible() {
    const lane = Math.floor(Math.random() * 3) - 1;
    state.collectibles.push({
      lane,
      z: 0.02,
      type: world.collectibles[Math.floor(Math.random() * world.collectibles.length)],
      collected: false,
      angle: 0,
    });
  }

  /* ────────────────────────────────────────────
     MAIN LOOP
  ──────────────────────────────────────────── */
  function start() {
    running = true;
    lastT   = performance.now();
    raf     = requestAnimationFrame(loop);
  }

  function stop() {
    running = false;
    if (raf) { cancelAnimationFrame(raf); raf = null; }
  }

  function setPaused(p) { paused = p; if (!p) { lastT = performance.now(); } }

  function loop(now) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    if (paused) return;

    const dt = Math.min((now - lastT) / 1000, 0.05);
    lastT = now;

    update(dt);
    draw();
    drawRain(dt);
  }

  /* ────────────────────────────────────────────
     UPDATE
  ──────────────────────────────────────────── */
  function update(dt) {
    const inp = state.driveInput;

    /* Speed control */
    if (inp.boost) {
      state.speedTarget = world.speedBase * 1.55;
    } else if (inp.forward) {
      state.speedTarget = world.speedBase * 1.2;
    } else if (inp.back) {
      state.speedTarget = world.speedBase * 0.55;
    } else {
      state.speedTarget = world.speedBase;
    }
    state.speed += (state.speedTarget - state.speed) * dt * 2.5;
    emit('onSpeedUpdate', Math.round(state.speed));

    /* Lane change */
    if (inp.left  && state.carLane >  -1) { state.carLane--; state.laneChangeT = 0; inp.left  = false; }
    if (inp.right && state.carLane <   1) { state.carLane++; state.laneChangeT = 0; inp.right = false; }
    state.laneChangeT = Math.min(state.laneChangeT + dt * 3, 1);
    const targetX = W/2 + state.carLane * (ROAD.roadWBot / 6);
    state.carX += (targetX - state.carX) * dt * 8;

    /* Distance */
    const distDelta = state.speed * dt;
    state.worldDist  += distDelta;
    state.totalDist  += distDelta;
    emit('onScoreUpdate', Math.round(state.score));

    /* Score */
    state.score += distDelta * 0.08 * world.scoreMultiplier;

    /* Fuel */
    state.fuel = Math.max(0, state.fuel - dt * 0.8);
    emit('onFuelUpdate', state.fuel);

    /* World transition */
    if (!state.worldTransiting && state.worldDist >= world.distanceToNext) {
      triggerWorldTransition();
    }

    /* Weather */
    state.weatherTimer += dt;
    if (state.weatherTimer >= state.weatherDur) {
      state.weatherTimer = 0;
      const cycle = world.weatherCycle;
      state.weatherIdx = (state.weatherIdx + 1) % cycle.length;
      setWeather(cycle[state.weatherIdx]);
    }

    /* Spawn obstacles */
    if (Math.random() < dt * 0.4 && state.obstacles.length < 5) spawnObstacle();
    if (Math.random() < dt * 0.3 && state.collectibles.length < 4) spawnCollectible();

    /* Update obstacles */
    for (let i = state.obstacles.length - 1; i >= 0; i--) {
      const o = state.obstacles[i];
      o.z += dt * o.speed * (state.speed / world.speedBase);
      if (o.z > 1.1) { state.obstacles.splice(i, 1); continue; }
      if (!o.hit && o.z > 0.88 && o.lane === state.carLane) {
        o.hit = true;
        state.shield = Math.max(0, state.shield - 12);
        emit('onShieldUpdate', state.shield);
        spawnHitParticles(state.carX, H * 0.78);
      }
    }

    /* Update collectibles */
    for (let i = state.collectibles.length - 1; i >= 0; i--) {
      const c = state.collectibles[i];
      c.z += dt * 0.55 * (state.speed / world.speedBase);
      c.angle += dt * 3;
      if (c.z > 1.1) { state.collectibles.splice(i, 1); continue; }
      if (!c.collected && c.z > 0.88 && c.lane === state.carLane) {
        c.collected = true;
        collectItem(c);
        state.collectibles.splice(i, 1);
      }
    }

    /* Stars twinkle */
    for (const s of state.stars) {
      s.twinkle += dt * s.speed;
      s.a = 0.4 + Math.sin(s.twinkle) * 0.5;
    }

    /* Particles */
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 300 * dt;
      p.life -= dt;
      p.a = Math.max(0, p.life / p.maxLife);
      if (p.life <= 0) state.particles.splice(i, 1);
    }

    /* Score flashes */
    for (let i = state.scoreFlashes.length - 1; i >= 0; i--) {
      const f = state.scoreFlashes[i];
      f.life -= dt;
      f.y -= 40 * dt;
      if (f.life <= 0) state.scoreFlashes.splice(i, 1);
    }

    /* Weather flash (storm/thunder) */
    if (wCfg && wCfg.flashChance && Math.random() < wCfg.flashChance) {
      const fl = document.getElementById('world-flash');
      if (fl) {
        fl.style.opacity = '0.15';
        setTimeout(() => { if (fl) fl.style.opacity = '0'; }, 80);
      }
    }
  }

  function collectItem(c) {
    switch (c.type) {
      case 'gem':    state.score += 50 * world.scoreMultiplier; addScoreFlash('+50', world.colors.accent); break;
      case 'boost':  state.speed = world.speedBase * 1.8; addScoreFlash('BOOST!', world.colors.primary); break;
      case 'oil':    state.fuel = Math.min(100, state.fuel + 20); addScoreFlash('FUEL+', '#00ff88'); break;
      case 'crystal':state.score += 150 * world.scoreMultiplier; addScoreFlash('+150', '#f0f9ff'); break;
      case 'starfuel': state.fuel = Math.min(100, state.fuel + 30); addScoreFlash('⚡ ENERGY', '#a855f7'); break;
      default:       state.score += 20 * world.scoreMultiplier; addScoreFlash('+20', '#fff'); break;
    }
    emit('onScoreUpdate', Math.round(state.score));
    spawnCollectParticles(state.carX, H * 0.75, world.colors.primary);
  }

  function addScoreFlash(text, color) {
    state.scoreFlashes.push({ text, color, x: W/2, y: H*0.6, life: 1.2, maxLife: 1.2 });
  }

  function spawnHitParticles(x, y) {
    for (let i = 0; i < 18; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 180 + 60;
      state.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        color: world.colors.secondary,
        r: Math.random() * 4 + 2,
        life: Math.random() * 0.5 + 0.3,
        maxLife: 0.8,
        a: 1,
      });
    }
  }

  function spawnCollectParticles(x, y, color) {
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 120 + 40;
      state.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 60,
        color,
        r: Math.random() * 3 + 1,
        life: Math.random() * 0.4 + 0.2,
        maxLife: 0.6,
        a: 1,
      });
    }
  }

  /* ────────────────────────────────────────────
     DRAW
  ──────────────────────────────────────────── */
  function draw() {
    ctx.clearRect(0, 0, W, H);

    drawSky();
    if (world.bgStars) drawStars();
    if (world.mountains) drawMountains();
    drawRoadSurface();
    if (world.buildings) drawBuildings();
    if (world.trees) drawTrees();
    drawRoadMarkings();
    drawGroundSides();
    drawFog();
    drawObstacles();
    drawCollectibles();
    drawCar();
    drawParticles();
    drawScoreFlashes();
    drawSpeedLines();
  }

  function drawSky() {
    const grd = ctx.createLinearGradient(0, 0, 0, ROAD.horizonY);
    grd.addColorStop(0, world.colors.skyTop);
    grd.addColorStop(1, world.colors.skyBot);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, ROAD.horizonY);
  }

  function drawStars() {
    for (const s of state.stars) {
      const x = (s.x / 1000) * W;
      const y = s.y;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(world.colors.star, s.a * 0.9);
      ctx.fill();
    }
  }

  function drawMountains() {
    ctx.save();
    for (const m of state.mountains) {
      const mx = m.x * W;
      const mw = m.w * W;
      const mh = m.h * H;
      const my = ROAD.horizonY;
      ctx.beginPath();
      ctx.moveTo(mx - mw/2, my);
      ctx.lineTo(mx, my - mh);
      ctx.lineTo(mx + mw/2, my);
      ctx.closePath();
      ctx.fillStyle = m.color;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawRoadSurface() {
    const vx = ROAD.vanishX;
    const vy = ROAD.vanishY;
    const rL = vx - ROAD.roadWTop / 2;
    const rR = vx + ROAD.roadWTop / 2;
    const bL = vx - ROAD.roadWBot / 2;
    const bR = vx + ROAD.roadWBot / 2;

    ctx.beginPath();
    ctx.moveTo(rL, vy);
    ctx.lineTo(rR, vy);
    ctx.lineTo(bR, H);
    ctx.lineTo(bL, H);
    ctx.closePath();

    const grd = ctx.createLinearGradient(0, vy, 0, H);
    grd.addColorStop(0, world.colors.roadL);
    grd.addColorStop(1, world.colors.roadR);
    ctx.fillStyle = grd;
    ctx.fill();
  }

  function drawRoadMarkings() {
    const vx = ROAD.vanishX;
    const vy = ROAD.vanishY;
    const now = performance.now() / 1000;
    const scrollOffset = (state.speed * now * 0.5) % 80;

    /* Lane dividers */
    const laneOffsets = [-1/3, 0, 1/3];
    for (const frac of laneOffsets) {
      if (frac === 0) continue;
      drawPerspectiveLine(vx + frac * ROAD.roadWTop / 2, vy,
                          vx + frac * ROAD.roadWBot / 2, H,
                          world.colors.stripe, 1, [18, 12], scrollOffset);
    }

    /* Center line */
    drawPerspectiveLine(vx, vy, vx, H, world.colors.stripe, 1.5, [22, 14], scrollOffset);

    /* Edge lines */
    drawPerspectiveLine(vx - ROAD.roadWTop/2, vy, vx - ROAD.roadWBot/2, H,
                        hexToRgba(world.colors.primary, 0.55), 1.5, [], 0);
    drawPerspectiveLine(vx + ROAD.roadWTop/2, vy, vx + ROAD.roadWBot/2, H,
                        hexToRgba(world.colors.primary, 0.55), 1.5, [], 0);
  }

  function drawPerspectiveLine(x1, y1, x2, y2, color, lw, dash, offset) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth   = lw;
    if (dash && dash.length) ctx.setLineDash(dash);
    if (offset) ctx.lineDashOffset = -offset;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  }

  function drawGroundSides() {
    const vx = ROAD.vanishX;
    const vy = ROAD.vanishY;
    /* Left ground */
    ctx.beginPath();
    ctx.moveTo(0, vy);
    ctx.lineTo(vx - ROAD.roadWTop/2, vy);
    ctx.lineTo(vx - ROAD.roadWBot/2, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fillStyle = world.colors.groundL;
    ctx.fill();
    /* Right ground */
    ctx.beginPath();
    ctx.moveTo(W, vy);
    ctx.lineTo(vx + ROAD.roadWTop/2, vy);
    ctx.lineTo(vx + ROAD.roadWBot/2, H);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = world.colors.groundR;
    ctx.fill();
  }

  function drawBuildings() {
    if (!world.buildings) return;
    const t = performance.now() / 1000;

    for (const b of state.buildings) {
      const baseX = ROAD.vanishX + b.side * (ROAD.roadWTop/2 + lerp(ROAD.roadWTop, ROAD.roadWBot, 1 - b.z) * 0.5);
      const baseY = lerp(ROAD.vanishY, H, b.z);
      const scale = b.z;
      const bw = b.w * scale;
      const bh = b.h * scale;
      const bx = baseX - bw / 2;
      const by = baseY - bh;

      ctx.fillStyle = b.color;
      ctx.fillRect(bx, by, bw, bh);

      /* Windows */
      const wc = world.colors.primary;
      for (let row = 0; row < b.windowRows; row++) {
        for (let col = 0; col < b.windowCols; col++) {
          const lit = Math.sin(t * 0.5 + row * col + b.offset) > 0.2;
          if (lit) {
            const wx = bx + (col + 0.5) * bw / (b.windowCols + 0.5) - 3 * scale;
            const wy = by + (row + 0.5) * bh / (b.windowRows + 0.5) - 3 * scale;
            ctx.fillStyle = hexToRgba(wc, 0.4 + Math.random() * 0.2);
            ctx.fillRect(wx, wy, 6 * scale, 4 * scale);
          }
        }
      }
    }
  }

  function drawTrees() {
    if (!world.trees) return;
    const t = performance.now() / 1000;
    for (const tr of state.trees) {
      const pz = tr.z;
      const baseX = ROAD.vanishX + tr.side * (ROAD.roadWTop/2 + lerp(60, ROAD.roadWBot/2 * 0.7, pz));
      const baseY = lerp(ROAD.vanishY, H, pz);
      const scale = pz * 0.7 + 0.1;
      const sw = Math.sin(t * 0.8 + tr.offset) * 3 * scale;

      ctx.save();
      ctx.translate(baseX + sw, baseY);
      /* Trunk */
      ctx.fillStyle = '#2d1b00';
      ctx.fillRect(-3*scale, -20*scale, 6*scale, 20*scale);
      /* Canopy */
      ctx.fillStyle = world.colors.primary;
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(0, -22*scale, 14*scale, 0, Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFog() {
    if (!wCfg || !wCfg.fogAlpha) return;
    const grd = ctx.createLinearGradient(0, ROAD.vanishY, 0, H * 0.75);
    grd.addColorStop(0, hexToRgba(world.colors.skyBot, wCfg.fogAlpha));
    grd.addColorStop(1, 'transparent');
    ctx.fillStyle = grd;
    ctx.fillRect(0, ROAD.vanishY, W, H * 0.4);
  }

  function perspectiveProject(lane, z) {
    const t = Math.pow(z, 1.4);
    const roadW = lerp(ROAD.roadWTop, ROAD.roadWBot, t);
    const laneX  = ROAD.vanishX + lane * (roadW / ROAD.LANES);
    const screenY = lerp(ROAD.vanishY, H, t);
    const scale   = lerp(0.05, 1.0, t);
    return { x: laneX, y: screenY, scale };
  }

  function drawObstacles() {
    for (const o of state.obstacles) {
      if (o.z < 0.05) continue;
      const proj = perspectiveProject(o.lane, o.z);
      const s = proj.scale;
      const x = proj.x;
      const y = proj.y;
      ctx.save();
      ctx.translate(x, y);
      if (o.hit) { ctx.globalAlpha = 0.3; }

      switch (o.type) {
        case 'car':
        case 'truck':
          drawPixelCar(s, world.colors.secondary, o.type === 'truck');
          break;
        case 'rock':
        case 'asteroid':
          drawPixelRock(s, '#888');
          break;
        default:
          drawPixelGeneric(s, world.colors.secondary);
      }
      ctx.restore();
    }
  }

  function drawPixelCar(s, color, isTruck) {
    const w = (isTruck ? 44 : 32) * s;
    const h = (isTruck ? 28 : 20) * s;
    ctx.fillStyle = color;
    ctx.fillRect(-w/2, -h, w, h);
    ctx.fillStyle = hexToRgba('#000', 0.4);
    ctx.fillRect(-w/2 + 4*s, -h + 4*s, w - 8*s, h * 0.5);
    /* taillights */
    ctx.fillStyle = '#ff2222';
    ctx.fillRect(-w/2 + 2*s, -5*s, 6*s, 4*s);
    ctx.fillRect(w/2 - 8*s, -5*s, 6*s, 4*s);
  }

  function drawPixelRock(s, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, -12*s, 16*s, 12*s, 0.2, 0, Math.PI*2);
    ctx.fill();
  }

  function drawPixelGeneric(s, color) {
    ctx.fillStyle = color;
    ctx.fillRect(-14*s, -24*s, 28*s, 24*s);
  }

  function drawCollectibles() {
    for (const c of state.collectibles) {
      if (c.z < 0.05 || c.collected) continue;
      const proj = perspectiveProject(c.lane, c.z);
      const s = proj.scale;
      ctx.save();
      ctx.translate(proj.x, proj.y - 8*s);
      ctx.rotate(Math.sin(c.angle) * 0.15);

      /* Glow ring */
      const gr = ctx.createRadialGradient(0,0,0, 0,0,18*s);
      gr.addColorStop(0, hexToRgba(world.colors.primary, 0.3));
      gr.addColorStop(1, 'transparent');
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(0, 0, 18*s, 0, Math.PI*2);
      ctx.fill();

      /* Icon */
      ctx.font = `${Math.max(10, 16*s)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(collectibleEmoji(c.type), 0, 0);
      ctx.restore();
    }
  }

  function collectibleEmoji(type) {
    const map = { gem:'💎', boost:'⚡', oil:'🛢', crystal:'✦', starfuel:'🌟', leaf:'🍀' };
    return map[type] || '✦';
  }

  function drawCar() {
    const x  = state.carX;
    const y  = H * 0.80;
    const s  = 1.0;
    const tilt = (state.carLane - 0) * 0.08;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    /* Shadow */
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 26, 8, 0, 0, Math.PI*2);
    ctx.fill();

    /* Body */
    ctx.fillStyle = '#e8eef5';
    ctx.fillRect(-20*s, -30*s, 40*s, 30*s);

    /* Cabin */
    ctx.fillStyle = hexToRgba(world.colors.primary, 0.15);
    ctx.fillRect(-14*s, -28*s, 28*s, 18*s);

    /* Headlights */
    ctx.fillStyle = world.colors.primary;
    ctx.shadowColor = world.colors.primary;
    ctx.shadowBlur  = 10;
    ctx.fillRect(-18*s, -32*s, 8*s, 4*s);
    ctx.fillRect(10*s,  -32*s, 8*s, 4*s);
    ctx.shadowBlur = 0;

    /* Accent stripe */
    ctx.fillStyle = world.colors.secondary;
    ctx.fillRect(-20*s, -14*s, 40*s, 3*s);

    ctx.restore();

    /* Engine exhaust particles */
    if (Math.random() < 0.3) {
      state.particles.push({
        x: x + (Math.random()-0.5)*16,
        y: y + 6,
        vx: (Math.random()-0.5)*20,
        vy: 40 + Math.random()*40,
        color: world.colors.primary,
        r: Math.random()*3+1,
        life: 0.3 + Math.random()*0.2,
        maxLife: 0.5,
        a: 0.5,
      });
    }
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.save();
      ctx.globalAlpha = p.a;
      ctx.fillStyle   = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawScoreFlashes() {
    for (const f of state.scoreFlashes) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, f.life * 1.5);
      ctx.fillStyle   = f.color;
      ctx.font        = 'bold 16px "Orbitron", monospace';
      ctx.textAlign   = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function drawSpeedLines() {
    if (state.speed < world.speedBase * 1.15) return;
    const alpha = Math.min(1, (state.speed - world.speedBase * 1.15) / (world.speedBase * 0.4));
    ctx.save();
    ctx.globalAlpha = alpha * 0.25;
    ctx.strokeStyle = world.colors.primary;
    ctx.lineWidth   = 1;
    for (let i = 0; i < 12; i++) {
      const x = Math.random() * W;
      const len = 20 + Math.random() * 60;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, len);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* Rain canvas */
  function drawRain(dt) {
    if (!wCfg || wCfg.rainIntensity === 0) {
      rainCtx.clearRect(0, 0, W, H);
      return;
    }
    const intensity = wCfg.rainIntensity;
    rainCtx.clearRect(0, 0, W, H);

    /* Spawn drops */
    while (state.rainDrops.length < intensity * 120) {
      state.rainDrops.push({
        x: Math.random() * W,
        y: Math.random() * H,
        len: Math.random() * 18 + 8,
        speed: Math.random() * 400 + 300,
        alpha: Math.random() * 0.5 + 0.2,
      });
    }

    rainCtx.strokeStyle = 'rgba(180,220,255,0.55)';
    rainCtx.lineWidth   = 0.8;
    for (const d of state.rainDrops) {
      d.y += d.speed * dt;
      d.x += 60 * dt;
      rainCtx.globalAlpha = d.alpha;
      rainCtx.beginPath();
      rainCtx.moveTo(d.x, d.y);
      rainCtx.lineTo(d.x + d.len * 0.2, d.y + d.len);
      rainCtx.stroke();
      if (d.y > H + 20) { d.y = -20; d.x = Math.random() * W; }
    }
    rainCtx.globalAlpha = 1;
  }

  /* ────────────────────────────────────────────
     WEATHER & WORLD
  ──────────────────────────────────────────── */
  function setWeather(name) {
    state.weather = name;
    wCfg = WEATHER_CONFIGS[name] || WEATHER_CONFIGS['clear'];
    if (wCfg.rainIntensity === 0) state.rainDrops = [];
    emit('onWeatherChange', name, wCfg);
  }

  function triggerWorldTransition() {
    if (state.worldTransiting) return;
    state.worldTransiting = true;
    const nextIdx = (state.worldIdx + 1) % WORLDS.length;
    emit('onTransition', nextIdx, WORLDS[nextIdx]);
  }

  function applyWorldChange(idx) {
    state.worldIdx   = idx;
    state.worldDist  = 0;
    state.weatherIdx = 0;
    state.weatherTimer = 0;
    world = WORLDS[idx];
    wCfg  = WEATHER_CONFIGS[world.weatherCycle[0]];
    state.weather = world.weatherCycle[0];
    state.worldTransiting = false;

    state.speedBase  = world.speedBase;
    state.speed      = world.speedBase;
    state.speedTarget = world.speedBase;
    state.obstacles  = [];
    state.collectibles = [];
    state.rainDrops  = [];

    spawnBuildings();
    spawnMountains();
    spawnTrees();
    buildStars();

    emit('onWorldChange', idx, world);
    emit('onWeatherChange', state.weather, wCfg);
  }

  /* ────────────────────────────────────────────
     INPUT
  ──────────────────────────────────────────── */
  function setInput(key, value) { state.driveInput[key] = value; }

  function setToyConnected(c) {
    state.toyConnected = c;
  }
  function setToyBattery(pct) { state.toyBattery = pct; }
  function setToySignal(dbm)  { state.toySignal  = dbm; }

  /* ────────────────────────────────────────────
     UTILS
  ──────────────────────────────────────────── */
  function lerp(a, b, t) { return a + (b - a) * t; }

  function hexToRgba(hex, alpha) {
    if (!hex) return `rgba(255,255,255,${alpha})`;
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function darken(hex, factor) {
    if (!hex) return '#000';
    const r = Math.round(parseInt(hex.slice(1,3),16) * factor);
    const g = Math.round(parseInt(hex.slice(3,5),16) * factor);
    const b = Math.round(parseInt(hex.slice(5,7),16) * factor);
    return `rgb(${r},${g},${b})`;
  }

  function getState() { return state; }
  function getWorld()  { return world; }
  function getWeather(){ return wCfg;  }

  return {
    init, start, stop, setPaused, resize, on,
    setInput, setToyConnected, setToyBattery, setToySignal,
    applyWorldChange, setWeather, triggerWorldTransition,
    getState, getWorld, getWeather,
  };

})();