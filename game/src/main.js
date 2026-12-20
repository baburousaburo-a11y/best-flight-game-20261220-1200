// Posthorn Peaks — Seaplane Mail Run. Game state, stage flow, scoring and
// the deterministic screenshot poses (?shot=1..4&seed=N).
import { buildWorld, buildCourse, STAGES, WORLD_R } from './world.js';
import { newFlight, stepFlight, ringCrossing, onStrip } from './flight.js';
import { createInput } from './input.js';
import { drawScene, drawHud, drawTitle, drawPause, drawEnd, drawStageCard } from './render.js';
import * as audio from './audio.js';
import { clamp } from './rng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 7) || 7;
const shot = params.get('shot');

let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const game = {
  state: 'title', // title | card | flying | paused | won | lost
  world: buildWorld(seed),
  stageIndex: 0, course: null, flight: null,
  ringIndex: 0, score: 0, best: Number(localStorage.getItem('posthorn-best') || 0),
  time: 0, timeLeft: 0, toast: '', toastT: 0, warning: '',
  camera: 'chase', target: null, cam: null,
  stagesDone: 0, totalRings: 0, totalDistance: 0,
  endTitle: '', endSub: '', stallBeepT: 0, prevPos: null, stageTime: 0,
};

function loadStage(index, keepScore) {
  game.stageIndex = index;
  game.course = buildCourse(index);
  game.flight = newFlight(game.course.stage.start);
  game.ringIndex = 0;
  game.timeLeft = game.course.stage.timeLimit;
  game.stageTime = 0;
  game.warning = '';
  game.toast = ''; game.toastT = 0;
  if (!keepScore) { game.score = 0; game.stagesDone = 0; game.totalRings = 0; game.totalDistance = 0; }
  updateTarget();
  game.prevPos = { ...game.flight };
}

function updateTarget() {
  if (game.ringIndex < game.course.rings.length) {
    const r = game.course.rings[game.ringIndex];
    game.target = { x: r.x, y: r.y, z: r.z };
  } else {
    game.target = { x: game.course.strip.x, y: 6, z: game.course.strip.z };
  }
}

function toast(text) { game.toast = text; game.toastT = 2.6; }
function announce(text) { statusEl.textContent = text; }

function startRun() {
  audio.initAudio();
  loadStage(0, false);
  game.state = 'card';
  announce('Stage 1. Press Enter to take off.');
}
function takeOff() {
  audio.initAudio();
  game.state = 'flying';
  toast(game.course.stage.name);
  announce('Flying. Thread the gold ring.');
}

function endRun(won, title, sub) {
  game.state = won ? 'won' : 'lost';
  game.endTitle = title; game.endSub = sub;
  if (game.score > game.best) {
    game.best = game.score;
    try { localStorage.setItem('posthorn-best', String(game.best)); } catch { /* private mode */ }
  }
  if (won) audio.postHorn(); else audio.crashNoise();
  announce(`${title}. Score ${game.score}.`);
}

function stageComplete() {
  const timeBonus = Math.round(game.timeLeft) * 4;
  const hullBonus = Math.round(game.flight.hull) * 3;
  const fuelBonus = Math.round(game.flight.fuel) * 2;
  game.score += 600 + timeBonus + hullBonus + fuelBonus;
  game.stagesDone++;
  audio.postHorn();
  if (game.stageIndex >= STAGES.length - 1) {
    endRun(true, 'MAIL DELIVERED! ✉', 'Every letter reached its island. The post horn sounds for you, pilot.');
  } else {
    toast(`Stage complete! +${600 + timeBonus + hullBonus + fuelBonus}`);
    loadStage(game.stageIndex + 1, true);
    game.state = 'card';
    announce(`${game.course.stage.name}. Press Enter to take off.`);
  }
}

const input = createInput(canvas, {
  onKey(k) {
    audio.initAudio();
    if (k === 'm') { toast(audio.toggleMute() ? 'Sound off' : 'Sound on'); return; }
    if (game.state === 'title' && (k === 'enter' || k === ' ')) startRun();
    else if (game.state === 'card' && (k === 'enter' || k === ' ')) takeOff();
    else if ((game.state === 'won' || game.state === 'lost') && k === 'enter') startRun();
    else if (game.state === 'flying' && (k === 'p' || k === 'escape')) game.state = 'paused';
    else if (game.state === 'paused' && (k === 'p' || k === 'escape' || k === 'enter')) game.state = 'flying';
    else if (game.state === 'paused' && k === 'q') { game.state = 'title'; loadStage(0, false); }
    else if (k === 'c' && (game.state === 'flying' || game.state === 'paused')) {
      game.camera = game.camera === 'chase' ? 'cockpit' : 'chase';
      toast(game.camera === 'cockpit' ? 'Cockpit view' : 'Chase view');
    }
  },
  onPointer() {
    audio.initAudio();
    if (game.state === 'title') startRun();
    else if (game.state === 'card') takeOff();
  },
  onWheel(delta) {
    if (game.flight) game.flight.throttle = clamp(game.flight.throttle + delta, 0, 1);
  },
});

function update(dt) {
  game.time += dt;
  game.toastT = Math.max(0, game.toastT - dt);
  if (game.state !== 'flying') {
    // Gentle title drift: the plane cruises a slow circuit for the backdrop.
    if (game.state === 'title' || game.state === 'won' || game.state === 'lost') {
      const f = game.flight;
      f.heading += dt * 0.045;
      f.x += Math.sin(f.heading) * 34 * dt;
      f.z += -Math.cos(f.heading) * 34 * dt;
      f.y += Math.sin(game.time * 0.5) * 3.5 * dt;
      f.roll = Math.sin(game.time * 0.4) * 0.16;
      f.pitch = Math.sin(game.time * 0.6) * 0.05;
      f.speed = 52; f.throttle = 0.62;
      // Keep the backdrop near the home lagoon.
      const d = Math.hypot(f.x, f.z - 1200);
      if (d > 2600) f.heading = Math.atan2(0 - f.x, -(1200 - f.z));
    }
    audio.updateAudio(0, 0, false);
    return;
  }

  const f = game.flight;
  const controls = input.sample();
  game.prevPos = { x: f.x, y: f.y, z: f.z };
  const st = game.course.stage;
  const events = stepFlight(f, controls, {
    world: game.world, wind: st.wind, windDir: st.windDir,
    gust: st.gust, gustPhase: game.stageIndex * 2.1, rain: st.rain, time: game.time,
  }, dt);
  game.totalDistance += f.speed * dt;
  game.stageTime += dt;
  game.timeLeft -= dt;
  audio.updateAudio(f.throttle, f.speed, true);

  for (const ev of events) {
    if (ev.type === 'ground-hit' || ev.type === 'hard-splash') {
      toast(ev.type === 'ground-hit' ? `💥 Scraped the island! Hull −${ev.damage}` : `🌊 Hard splash! Hull −${ev.damage}`);
      audio.splashThud(true);
      game.score = Math.max(0, game.score - 120);
    } else if (ev.type === 'crashed') {
      endRun(false, 'DITCHED IN THE LAGOON', 'The mailbags are soggy, but the pilot swims ashore. Try again.');
      return;
    } else if (ev.type === 'landed') {
      audio.splashThud(false);
      if (game.ringIndex >= game.course.rings.length) {
        const strip = onStrip(f, game.course.strip);
        if (strip.inside && strip.aligned) { stageComplete(); return; }
        if (strip.inside) toast('On the strip but crooked — line up and settle again!');
        else toast('Down on the water — taxi or take off (R) and reach the lit strip!');
      } else {
        toast('Splashed down early — throttle up (R) to take off again!');
      }
    }
  }

  // Ring threading.
  if (game.ringIndex < game.course.rings.length) {
    const ring = game.course.rings[game.ringIndex];
    const cross = ringCrossing(game.prevPos, f, ring);
    if (cross) {
      if (cross.through) {
        ring.taken = true;
        game.ringIndex++;
        game.totalRings++;
        const pts = cross.centred ? 350 : 220;
        game.score += pts;
        toast(cross.centred ? `✉ Dead centre! +${pts}` : `✉ Ring threaded! +${pts}`);
        audio.ringChime(cross.centred);
        updateTarget();
        if (game.ringIndex >= game.course.rings.length) toast('All rings! Land on the lit water strip 🛬');
      } else if (cross.off < ring.r * 2.6) {
        toast('Missed the hoop — circle back!');
        audio.missBuzz();
      }
    }
  }

  // Warnings: stall beep, fuel, boundary, timer.
  game.warning = '';
  if (f.stall) {
    game.stallBeepT -= dt;
    if (game.stallBeepT <= 0) { audio.stallWarning(); game.stallBeepT = 0.7; }
  }
  if (f.fuel <= 0) game.warning = '⛽ Out of fuel — glide to the water!';
  else if (f.fuel < 22) game.warning = '⛽ Fuel low!';
  const distHome = Math.hypot(f.x, f.z);
  if (distHome > WORLD_R) game.warning = '🧭 Turn back — open ocean beyond the chart!';
  if (distHome > WORLD_R + 1400) {
    endRun(false, 'LOST OVER THE OCEAN', 'The chart ended and so did the fuel. The mail waits another day.');
    return;
  }
  if (game.timeLeft <= 0) {
    endRun(false, 'DARKNESS FALLS', 'Night catches the seaplane still carrying undelivered mail.');
    return;
  }
  if (f.fuel <= 0 && f.landed && game.ringIndex < game.course.rings.length) {
    endRun(false, 'STRANDED ON THE WATER', 'No fuel, no rings, no delivery — a fishing boat tows you home.');
  }
}

function draw() {
  if (game.state === 'title') drawTitle(ctx, W, H, game);
  else if (game.state === 'card') drawStageCard(ctx, W, H, game);
  else if (game.state === 'paused') drawPause(ctx, W, H, game);
  else if (game.state === 'won' || game.state === 'lost') drawEnd(ctx, W, H, game);
  else { drawScene(ctx, W, H, game); drawHud(ctx, W, H, game); }
}

// ---- Screenshot poses ----------------------------------------------------
// ?shot=1 cover gameplay (ring ahead), 2 title, 3 sunset stage, 4 landing.
function setupShot(n) {
  loadStage(0, false);
  if (n === 1) {
    // Mid-course, banked gently, gold ring dead ahead over the volcano.
    game.state = 'flying';
    game.flight = newFlight({ x: -705, z: 1245, y: 222, heading: -0.62 });
    game.flight.speed = 58; game.flight.throttle = 0.68; game.flight.roll = -0.22;
    game.flight.fuel = 82; game.flight.hull = 94;
    game.course.rings[0].taken = true; game.course.rings[1].taken = true;
    game.ringIndex = 2; game.score = 570; game.timeLeft = 198;
    updateTarget();
  } else if (n === 2) {
    game.state = 'title';
    game.flight = newFlight({ x: 350, z: 1750, y: 230, heading: -0.25 });
    game.best = 0;
  } else if (n === 3) {
    loadStage(1, false);
    game.state = 'flying';
    game.flight = newFlight({ x: 2280, z: 760, y: 265, heading: 0.55 });
    game.flight.speed = 61; game.flight.throttle = 0.72; game.flight.roll = 0.3;
    game.flight.fuel = 64; game.flight.hull = 88;
    game.course.rings[0].taken = true;
    game.ringIndex = 1; game.score = 1450; game.timeLeft = 172;
    updateTarget();
  } else if (n === 4) {
    // Final approach to the lit strip, low over the lagoon.
    game.state = 'flying';
    game.course.rings.forEach((r) => { r.taken = true; });
    game.ringIndex = game.course.rings.length;
    const s = game.course.strip;
    game.flight = newFlight({
      x: s.x - Math.sin(s.heading) * 460, z: s.z + Math.cos(s.heading) * 460,
      y: 62, heading: s.heading,
    });
    game.flight.speed = 41; game.flight.throttle = 0.34; game.flight.pitch = -0.08;
    game.flight.fuel = 47; game.flight.hull = 91;
    game.score = 2380; game.timeLeft = 96;
    updateTarget();
  }
  game.time = 12.5;
}

loadStage(0, false);
game.flight = newFlight({ x: 350, z: 1750, y: 230, heading: -0.25 });
if (shot) setupShot(Number(shot));

let last = performance.now();
let frames = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shot) update(dt);
  else { game.time += dt * 0.25; game.toastT = 0; }
  draw();
  frames++;
  if (shot && frames >= 6) window.__shotReady = true;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
