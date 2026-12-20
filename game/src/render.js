// Canvas renderer: a small software 3D projector paints the archipelago
// (heightfield terrain, sea, palms, villages, clouds, volcano smoke), the
// glowing mail rings and water strip, the seaplane in chase or cockpit
// view, and a lit instrument panel with tapes, gauges, compass and minimap.
import { clamp, lerp, headingDeg, compassPoint, smoothNoise } from './rng.js';
import { terrainHeight } from './world.js';

function mix(c1, c2, t) {
  return [Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)), Math.round(lerp(c1[2], c2[2], t))];
}
function css(c, a = 1) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }
function hexRgb(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }

export function makeCamera(game, W, H) {
  const f = game.flight;
  const cockpit = game.camera === 'cockpit';
  const back = cockpit ? 2 : 46;
  const up = cockpit ? 4.5 : 15;
  const fx = Math.sin(f.heading), fz = -Math.cos(f.heading);
  const cam = {
    x: f.x - fx * back, z: f.z - fz * back, y: f.y + up,
    fx, fz, rx: Math.cos(f.heading), rz: Math.sin(f.heading),
    pitch: f.pitch * 0.55 - (cockpit ? 0.02 : 0.10),
    focal: H * 1.02, W, H,
  };
  cam.cosP = Math.cos(cam.pitch); cam.sinP = Math.sin(cam.pitch);
  return cam;
}

// Project a world point; returns {x,y,z} screen + depth, or null behind.
export function project(cam, x, y, z) {
  const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const right = dx * cam.rx + dz * cam.rz;
  const fwdH = dx * cam.fx + dz * cam.fz;
  const depth = fwdH * cam.cosP + dy * cam.sinP;
  if (depth < 4) return null;
  const upv = -fwdH * cam.sinP + dy * cam.cosP;
  return {
    x: cam.W / 2 + (right / depth) * cam.focal,
    y: cam.H / 2 - (upv / depth) * cam.focal,
    z: depth,
  };
}

function terrainColor(h, slope, stage, shade, seed, x, z) {
  let c;
  if (h < 0.6) c = mix([24, 110, 150], [64, 170, 190], clamp((h + 26) / 27, 0, 1)); // lagoon shallows
  else if (h < 5) c = [238, 220, 170];        // sand
  else if (h < 42) c = mix([104, 182, 96], [38, 122, 70], smoothNoise(x / 190, z / 190, seed));
  else if (h < 95) c = mix([52, 138, 78], [96, 128, 84], (h - 42) / 53); // jungle to scrub
  else if (h < 150) c = mix([110, 104, 96], [84, 76, 72], slope);        // volcanic rock
  else c = mix([84, 76, 72], [150, 140, 132], clamp((h - 150) / 80, 0, 1)); // ash summit
  if (stage === 1) c = mix(c, [255, 150, 90], 0.20);   // sunset wash
  if (stage === 2) c = mix(c, [70, 90, 115], 0.34);    // storm gloom
  const s = 0.72 + shade * 0.42;
  return [clamp(c[0] * s, 0, 255), clamp(c[1] * s, 0, 255), clamp(c[2] * s, 0, 255)];
}

function drawSky(ctx, W, H, game) {
  const st = game.course.stage;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, st.sky[0]); g.addColorStop(0.55, st.sky[1]); g.addColorStop(0.78, st.sky[2]);
  g.addColorStop(1, st.fog);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Sun disc with halo, placed by stage time of day.
  const sunX = W * (0.24 + st.sun * 0.5), sunY = H * (0.16 + (1 - st.sun) * 0.34);
  const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
  halo.addColorStop(0, game.stageIndex === 2 ? 'rgba(220,230,240,0.5)' : 'rgba(255,244,200,0.95)');
  halo.addColorStop(0.18, 'rgba(255,220,150,0.45)');
  halo.addColorStop(1, 'rgba(255,220,150,0)');
  ctx.fillStyle = halo; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = game.stageIndex === 2 ? '#dfe7ee' : '#fff6d8';
  ctx.beginPath(); ctx.arc(sunX, sunY, game.stageIndex === 1 ? 30 : 24, 0, 7); ctx.fill();
}

function drawTerrain(ctx, cam, game) {
  const f = game.flight, world = game.world;
  const step = 82, N = 50;
  const cx = Math.round((f.x + cam.fx * 1050) / step) * step;
  const cz = Math.round((f.z + cam.fz * 1050) / step) * step;
  const x0 = cx - (N / 2) * step, z0 = cz - (N / 2) * step;
  // Height grid, reused by every quad corner.
  const hs = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    hs[j * (N + 1) + i] = terrainHeight(world, x0 + i * step, z0 + j * step);
  }
  const fog = hexRgb(game.course.stage.fog);
  const quads = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const wx = x0 + i * step, wz = z0 + j * step;
    const h00 = hs[j * (N + 1) + i], h10 = hs[j * (N + 1) + i + 1];
    const h01 = hs[(j + 1) * (N + 1) + i], h11 = hs[(j + 1) * (N + 1) + i + 1];
    const midH = (h00 + h10 + h01 + h11) / 4;
    const p = [
      project(cam, wx, Math.max(h00, 0), wz),
      project(cam, wx + step, Math.max(h10, 0), wz),
      project(cam, wx + step, Math.max(h11, 0), wz + step),
      project(cam, wx, Math.max(h01, 0), wz + step),
    ];
    if (p.some((q) => !q)) continue;
    if (p.every((q) => q.x < -80 || q.x > cam.W + 80) || p.every((q) => q.y < -80 || q.y > cam.H + 80)) continue;
    const depth = (p[0].z + p[2].z) / 2;
    const slope = clamp(Math.abs(h10 - h00) / step + Math.abs(h01 - h00) / step, 0, 1);
    // Cheap sun shading from the east-facing slope.
    const shade = clamp(0.5 + (h00 - h10) / (step * 0.9) + (h01 - h00) / (step * 2.2), 0, 1);
    let col = terrainColor(midH, slope, game.stageIndex, shade, world.seed, wx, wz);
    if (midH < 0.6) { // animated sparkle on the sea
      const sp = smoothNoise(wx / 140 + game.time * 0.25, wz / 140, world.seed + 9);
      col = mix(col, [190, 235, 245], sp * sp * 0.26);
    }
    col = mix(col, fog, clamp((depth - 900) / 2600, 0, 0.92));
    quads.push({ p, depth, col });
  }
  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    ctx.fillStyle = css(q.col);
    ctx.beginPath();
    ctx.moveTo(q.p[0].x, q.p[0].y);
    for (let k = 1; k < 4; k++) ctx.lineTo(q.p[k].x, q.p[k].y);
    ctx.closePath(); ctx.fill();
  }
}

function drawStrip(ctx, cam, game) {
  const s = game.course.strip;
  const fx = Math.sin(s.heading), fz = -Math.cos(s.heading);
  const rx = Math.cos(s.heading), rz = Math.sin(s.heading);
  const corner = (a, b) => project(cam, s.x + fx * a + rx * b, 1.2, s.z + fz * a + rz * b);
  const pts = [corner(-s.len / 2, -s.wid / 2), corner(s.len / 2, -s.wid / 2), corner(s.len / 2, s.wid / 2), corner(-s.len / 2, s.wid / 2)];
  if (pts.some((p) => !p)) return;
  const active = game.ringIndex >= game.course.rings.length;
  ctx.fillStyle = active ? 'rgba(20,90,110,0.85)' : 'rgba(30,80,100,0.55)';
  ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = active ? 'rgba(125,255,176,0.95)' : 'rgba(180,240,255,0.6)'; ctx.lineWidth = clamp(1600 / pts[0].z, 1.5, 6); ctx.stroke();
  // Centreline dashes + edge buoys with lights.
  for (let a = -s.len / 2 + 30; a < s.len / 2; a += 62) {
    const p1 = corner(a, 0), p2 = corner(a + 30, 0);
    if (!p1 || !p2) continue;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = clamp(320 / p1.z, 1, 7);
    ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
  }
  for (let a = -s.len / 2; a <= s.len / 2; a += 86) {
    for (const b of [-s.wid / 2, s.wid / 2]) {
      const p = corner(a, b); if (!p) continue;
      const r = clamp(900 / p.z, 1.5, 9);
      ctx.fillStyle = '#ffcf4d'; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,240,180,0.55)'; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, 7); ctx.fill();
    }
  }
  // Threshold arrows.
  const t1 = corner(-s.len / 2 + 8, -14), t2 = corner(-s.len / 2 + 70, 0), t3 = corner(-s.len / 2 + 8, 14);
  if (t1 && t2 && t3) {
    ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = clamp(700 / t2.z, 2, 10);
    ctx.beginPath(); ctx.moveTo(t1.x, t1.y); ctx.lineTo(t2.x, t2.y); ctx.lineTo(t3.x, t3.y); ctx.stroke();
  }
}

function drawRings(ctx, cam, game) {
  const rings = game.course.rings;
  // Draw far rings first.
  const order = rings.map((r, i) => i).sort((a, b) =>
    Math.hypot(rings[b].x - cam.x, rings[b].z - cam.z) - Math.hypot(rings[a].x - cam.x, rings[a].z - cam.z));
  for (const i of order) {
    const r = rings[i];
    if (r.taken) continue;
    const isNext = i === game.ringIndex;
    const rx = Math.cos(r.heading), rz = Math.sin(r.heading);
    const pts = [];
    let ok = true;
    for (let k = 0; k <= 28; k++) {
      const a = (k / 28) * Math.PI * 2;
      const p = project(cam, r.x + rx * Math.cos(a) * r.r, r.y + Math.sin(a) * r.r, r.z + rz * Math.cos(a) * r.r);
      if (!p) { ok = false; break; }
      pts.push(p);
    }
    if (!ok) continue;
    const pulse = isNext ? 0.75 + Math.sin(game.time * 5) * 0.25 : 0.5;
    const col = isNext ? `rgba(255,196,64,${pulse})` : 'rgba(120,220,255,0.5)';
    ctx.strokeStyle = col;
    ctx.lineWidth = clamp((isNext ? 2600 : 1500) / pts[0].z, 2, 16);
    ctx.shadowColor = isNext ? '#ffb52e' : '#59c8ff'; ctx.shadowBlur = isNext ? 22 : 8;
    ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
    ctx.shadowBlur = 0;
    // Inner rim + mail-bag pennants on the next ring.
    ctx.strokeStyle = isNext ? 'rgba(255,246,210,0.9)' : 'rgba(220,245,255,0.55)';
    ctx.lineWidth = clamp(800 / pts[0].z, 1, 5);
    ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.stroke();
    if (isNext) {
      // Light pillar so the target reads from kilometres away.
      const base = project(cam, r.x, 0, r.z), top = project(cam, r.x, r.y + 260, r.z);
      if (base && top) {
        const grad = ctx.createLinearGradient(0, top.y, 0, base.y);
        grad.addColorStop(0, 'rgba(255,205,90,0)');
        grad.addColorStop(1, 'rgba(255,205,90,0.35)');
        ctx.fillStyle = grad;
        const wdt = clamp(2600 / base.z, 3, 34);
        ctx.fillRect(base.x - wdt / 2, top.y, wdt, base.y - top.y);
      }
      const c = project(cam, r.x, r.y, r.z);
      if (c) {
        ctx.fillStyle = '#fff3cf';
        ctx.font = `bold ${clamp(5200 / c.z, 12, 30)}px system-ui,sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(`✉ ${i + 1}`, c.x, c.y - clamp(3400 / c.z, 16, 54));
      }
    }
  }
}

function drawProps(ctx, cam, game) {
  const world = game.world, f = game.flight;
  const items = [];
  for (const p of world.palms) {
    const d = Math.hypot(p.x - f.x, p.z - f.z);
    if (d < 2400) items.push({ kind: 'palm', ...p, d });
  }
  for (const v of world.villages) {
    const d = Math.hypot(v.x - f.x, v.z - f.z);
    if (d < 3200) items.push({ kind: 'village', ...v, d });
  }
  for (const b of world.boats) {
    const d = Math.hypot(b.x - f.x, b.z - f.z);
    if (d < 2600 && terrainHeight(world, b.x, b.z) < 0) items.push({ kind: 'boat', ...b, d });
  }
  items.sort((a, b) => b.d - a.d);
  for (const it of items) {
    if (it.kind === 'palm') {
      const base = project(cam, it.x, it.h, it.z);
      const top = project(cam, it.x + it.lean * 14, it.h + 17 * it.s, it.z);
      if (!base || !top || base.z < 30) continue;
      const wdt = clamp(260 / base.z, 0.7, 4);
      ctx.strokeStyle = '#7a5a38'; ctx.lineWidth = wdt;
      ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y); ctx.stroke();
      ctx.strokeStyle = game.stageIndex === 2 ? '#2e6b4a' : '#2f9e5f'; ctx.lineWidth = wdt * 0.8;
      const fr = clamp(900 * it.s / base.z, 2, 22);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + it.lean;
        ctx.beginPath(); ctx.moveTo(top.x, top.y);
        ctx.quadraticCurveTo(top.x + Math.cos(a) * fr, top.y - fr * 0.45, top.x + Math.cos(a) * fr * 1.25, top.y + fr * 0.3);
        ctx.stroke();
      }
    } else if (it.kind === 'village') {
      for (let k = 0; k < it.huts; k++) {
        const a = it.rot + k * 2.4, rr = 26 + (k % 3) * 30;
        const hx = it.x + Math.cos(a) * rr, hz = it.z + Math.sin(a) * rr;
        const hh = Math.max(terrainHeight(world, hx, hz), 1);
        const p = project(cam, hx, hh, hz);
        if (!p) continue;
        const s = clamp(1500 / p.z, 1.5, 15);
        ctx.fillStyle = '#e8dcc2'; ctx.fillRect(p.x - s / 2, p.y - s * 0.7, s, s * 0.7);
        ctx.fillStyle = '#b5563c';
        ctx.beginPath(); ctx.moveTo(p.x - s * 0.65, p.y - s * 0.7); ctx.lineTo(p.x, p.y - s * 1.25); ctx.lineTo(p.x + s * 0.65, p.y - s * 0.7); ctx.closePath(); ctx.fill();
        if (game.stageIndex > 0) { ctx.fillStyle = 'rgba(255,214,120,0.95)'; ctx.fillRect(p.x - s * 0.12, p.y - s * 0.45, s * 0.24, s * 0.24); }
      }
    } else {
      const bob = Math.sin(game.time * 1.4 + it.x) * 0.7;
      const p = project(cam, it.x, 1 + bob, it.z);
      if (!p) continue;
      const s = clamp(2200 / p.z, 2, 26);
      const hullCols = ['#d94f3d', '#2e7fb8', '#e8a33d', '#3d9e6b'];
      ctx.fillStyle = hullCols[it.hue];
      ctx.beginPath(); ctx.moveTo(p.x - s, p.y); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x + s * 0.6, p.y + s * 0.4); ctx.lineTo(p.x - s * 0.6, p.y + s * 0.4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#f4ecd8'; ctx.lineWidth = Math.max(1, s * 0.08);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x, p.y - s * 1.5); ctx.lineTo(p.x + s * 0.7, p.y - s * 0.15); ctx.closePath(); ctx.stroke();
    }
  }
  // Volcano smoke plumes.
  for (const isl of world.islands) {
    if (!isl.volcano) continue;
    const summitY = terrainHeight(world, isl.x, isl.z);
    for (let k = 0; k < 9; k++) {
      const t = (game.time * 0.05 + k / 9) % 1;
      const px = isl.x + t * 340 * Math.sin(game.course.stage.windDir) + Math.sin(k * 7 + game.time * 0.4) * 26 * t;
      const pz = isl.z - t * 340 * Math.cos(game.course.stage.windDir);
      const py = summitY + 24 + t * 300;
      const p = project(cam, px, py, pz);
      if (!p) continue;
      const r = clamp((46 + t * 190) * cam.focal / p.z * 0.55, 4, 170);
      ctx.fillStyle = `rgba(${game.stageIndex === 2 ? '120,130,142' : '235,232,228'},${0.34 * (1 - t)})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill();
    }
    // Ember glow in the crater at dusk / storm.
    if (game.stageIndex > 0) {
      const p = project(cam, isl.x, summitY + 8, isl.z);
      if (p) {
        const r = clamp(9000 / p.z, 3, 46);
        const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, r * 2.4);
        g.addColorStop(0, 'rgba(255,140,50,0.85)'); g.addColorStop(1, 'rgba(255,90,30,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.4, 0, 7); ctx.fill();
      }
    }
  }
  // Clouds (billboard puffs), nearer ones translucent over the view.
  const clouds = world.clouds
    .map((c) => ({ ...c, d: Math.hypot(c.x - f.x, c.z - f.z) }))
    .filter((c) => c.d < 5200).sort((a, b) => b.d - a.d);
  for (const c of clouds) {
    const drift = (game.time * game.course.stage.wind * 2.2) % 400;
    const p = project(cam, c.x + Math.sin(game.course.stage.windDir) * drift, c.y, c.z - Math.cos(game.course.stage.windDir) * drift);
    if (!p || p.z < 430) continue;
    const r = clamp(c.s * cam.focal / p.z * 0.42, 6, 150);
    const alpha = game.stageIndex === 2 ? 0.45 : 0.58;
    ctx.fillStyle = game.stageIndex === 1 ? `rgba(255,205,180,${alpha})` : game.stageIndex === 2 ? `rgba(150,162,178,${alpha})` : `rgba(255,255,255,${alpha})`;
    for (let k = 0; k < c.puff; k++) {
      const ox = (k - c.puff / 2) * r * 0.55, oy = Math.sin(k * 2.7) * r * 0.14;
      ctx.beginPath(); ctx.ellipse(p.x + ox, p.y + oy, r * (0.55 + (k % 3) * 0.13), r * 0.3, 0, 0, 7); ctx.fill();
    }
  }
}

// The seaplane, drawn big in chase view: cream fuselage, teal wings with
// mail stripes, twin pontoons, spinning prop blur, banking with the roll.
export function drawPlane(ctx, W, H, game) {
  const f = game.flight;
  if (game.camera === 'cockpit') { drawCockpit(ctx, W, H, game); return; }
  const cx = W / 2, cy = H * 0.635 - f.pitch * H * 0.10;
  const s = Math.min(W, H) / 780;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-f.roll * 0.82);
  ctx.scale(s * 1.12, s * 0.82);
  // Shadow-side wing + main wing.
  const wing = (dir) => {
    ctx.fillStyle = dir < 0 ? '#177e8c' : '#1d97a8';
    ctx.beginPath();
    ctx.moveTo(dir * 18, -34); ctx.lineTo(dir * 238, -6); ctx.lineTo(dir * 244, 16);
    ctx.lineTo(dir * 30, 6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffb52e';
    ctx.beginPath();
    ctx.moveTo(dir * 196, -13); ctx.lineTo(dir * 238, -6); ctx.lineTo(dir * 244, 16); ctx.lineTo(dir * 202, 12);
    ctx.closePath(); ctx.fill();
    // Roundel.
    ctx.fillStyle = '#fdf6e3'; ctx.beginPath(); ctx.ellipse(dir * 150, 0, 26, 10, dir * 0.1, 0, 7); ctx.fill();
    ctx.fillStyle = '#d94f3d'; ctx.beginPath(); ctx.ellipse(dir * 150, 0, 13, 5, dir * 0.1, 0, 7); ctx.fill();
  };
  wing(-1); wing(1);
  // Tailplane + fin.
  ctx.fillStyle = '#177e8c';
  ctx.beginPath(); ctx.moveTo(-72, 66); ctx.lineTo(72, 66); ctx.lineTo(58, 84); ctx.lineTo(-58, 84); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#d94f3d';
  ctx.beginPath(); ctx.moveTo(-7, 30); ctx.lineTo(7, 30); ctx.lineTo(10, 82); ctx.lineTo(-10, 82); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fdf6e3'; ctx.font = 'bold 15px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('✉', 0, 66);
  // Fuselage (seen from behind-above, tapering to the tail).
  const fus = ctx.createLinearGradient(-34, 0, 34, 0);
  fus.addColorStop(0, '#e8dcc0'); fus.addColorStop(0.5, '#fdf6e3'); fus.addColorStop(1, '#d9c9a4');
  ctx.fillStyle = fus;
  ctx.beginPath();
  ctx.moveTo(0, -118);
  ctx.bezierCurveTo(36, -104, 40, -40, 30, 22);
  ctx.bezierCurveTo(22, 62, 12, 84, 0, 90);
  ctx.bezierCurveTo(-12, 84, -22, 62, -30, 22);
  ctx.bezierCurveTo(-40, -40, -36, -104, 0, -118);
  ctx.closePath(); ctx.fill();
  // Mail stripe + registration.
  ctx.fillStyle = '#d94f3d'; ctx.fillRect(-31, -18, 62, 13);
  ctx.fillStyle = '#fdf6e3'; ctx.font = 'bold 11px system-ui,sans-serif';
  ctx.fillText('POSTHORN AIR MAIL', 0, -7);
  // Canopy glass.
  const glass = ctx.createLinearGradient(0, -108, 0, -52);
  glass.addColorStop(0, '#bfe9f5'); glass.addColorStop(1, '#3d7ea6');
  ctx.fillStyle = glass;
  ctx.beginPath(); ctx.ellipse(0, -80, 21, 30, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-7, -92, 6, 13, -0.3, 0, 7); ctx.fill();
  // Engine cowling + prop blur disc ahead of the nose.
  ctx.fillStyle = '#8c3b2e';
  ctx.beginPath(); ctx.ellipse(0, -116, 17, 12, 0, 0, 7); ctx.fill();
  const blur = 0.16 + f.throttle * 0.2;
  ctx.fillStyle = `rgba(40,36,32,${blur})`;
  ctx.beginPath(); ctx.ellipse(0, -124, 74, 13, 0, 0, 7); ctx.fill();
  const pa = game.time * (14 + f.throttle * 46);
  ctx.strokeStyle = 'rgba(60,50,40,0.65)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.cos(pa) * 70, -124 + Math.sin(pa) * 11);
  ctx.lineTo(-Math.cos(pa) * 70, -124 - Math.sin(pa) * 11);
  ctx.stroke();
  // Pontoons + struts.
  for (const dir of [-1, 1]) {
    ctx.strokeStyle = '#6b5a44'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(dir * 20, 8); ctx.lineTo(dir * 52, 52); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(dir * 16, -42); ctx.lineTo(dir * 52, 30); ctx.stroke();
    const pon = ctx.createLinearGradient(dir * 38, 0, dir * 66, 0);
    pon.addColorStop(0, '#c9b48c'); pon.addColorStop(0.5, '#f2e4c4'); pon.addColorStop(1, '#b39d72');
    ctx.fillStyle = pon;
    ctx.beginPath();
    ctx.moveTo(dir * 52, -58);
    ctx.bezierCurveTo(dir * 66, -30, dir * 66, 44, dir * 52, 74);
    ctx.bezierCurveTo(dir * 38, 44, dir * 38, -30, dir * 52, -58);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#177e8c'; ctx.fillRect(dir > 0 ? 40 : -64, 30, 24, 9);
  }
  ctx.restore();
  // Splash spray when skimming the water.
  if (f.splash > 0.05 && f.y < 26) {
    ctx.fillStyle = 'rgba(230,248,255,0.8)';
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI - Math.PI / 2 + Math.sin(game.time * 31 + k) * 0.2;
      const r = (60 + (k % 5) * 26) * f.splash * (W / 1280);
      ctx.beginPath();
      ctx.arc(cx + Math.cos(a) * r * 1.7, cy + 92 * s + Math.abs(Math.sin(a)) * r * 0.5, 3 + (k % 4), 0, 7);
      ctx.fill();
    }
  }
}

function drawCockpit(ctx, W, H, game) {
  const f = game.flight;
  ctx.save();
  ctx.translate(W / 2, H);
  ctx.rotate(-f.roll * 0.35);
  // Nose + prop arc.
  ctx.fillStyle = '#8c3b2e';
  ctx.beginPath(); ctx.ellipse(0, -H * 0.16, W * 0.085, H * 0.1, 0, Math.PI, 0); ctx.fill();
  ctx.fillStyle = 'rgba(40,36,32,0.22)';
  ctx.beginPath(); ctx.ellipse(0, -H * 0.24, W * 0.2, H * 0.035, 0, 0, 7); ctx.fill();
  // Dashboard coaming.
  const dash = ctx.createLinearGradient(0, -H * 0.3, 0, 0);
  dash.addColorStop(0, '#3a2f28'); dash.addColorStop(1, '#191310');
  ctx.fillStyle = dash;
  ctx.beginPath();
  ctx.moveTo(-W * 0.62, 0); ctx.lineTo(-W * 0.5, -H * 0.24);
  ctx.quadraticCurveTo(0, -H * 0.33, W * 0.5, -H * 0.24);
  ctx.lineTo(W * 0.62, 0); ctx.closePath(); ctx.fill();
  // Windscreen posts.
  ctx.strokeStyle = 'rgba(30,24,20,0.9)'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.moveTo(-W * 0.34, -H * 0.26); ctx.lineTo(-W * 0.42, -H * 0.72); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W * 0.34, -H * 0.26); ctx.lineTo(W * 0.42, -H * 0.72); ctx.stroke();
  ctx.restore();
}

// ---- HUD -----------------------------------------------------------------
function panel(ctx, x, y, w, h, r = 12) {
  ctx.fillStyle = 'rgba(10,24,34,0.72)';
  ctx.strokeStyle = 'rgba(255,214,140,0.55)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.stroke();
}
function gauge(ctx, cx, cy, r, frac, label, value, col) {
  ctx.fillStyle = '#12222e'; ctx.strokeStyle = 'rgba(255,230,180,0.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke();
  for (let k = 0; k <= 10; k++) {
    const a = Math.PI * 0.75 + (k / 10) * Math.PI * 1.5;
    ctx.strokeStyle = k % 5 === 0 ? '#ffe9b8' : 'rgba(255,233,184,0.45)';
    ctx.lineWidth = k % 5 === 0 ? 2.4 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78);
    ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92);
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
  ctx.strokeStyle = col; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); ctx.stroke();
  ctx.fillStyle = '#ffd98a'; ctx.beginPath(); ctx.arc(cx, cy, 4, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffeec4'; ctx.font = `bold ${Math.max(11, r * 0.34)}px system-ui,sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(value, cx, cy + r * 0.52);
  ctx.fillStyle = 'rgba(255,233,184,0.75)'; ctx.font = `${Math.max(9, r * 0.24)}px system-ui,sans-serif`;
  ctx.fillText(label, cx, cy + r * 0.8);
}
function bar(ctx, x, y, w, frac, label, col, warn) {
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 13, 6); ctx.fill();
  ctx.fillStyle = warn && Math.sin(performance.now() / 160) > 0 ? '#ff5a4d' : col;
  if (frac > 0.01) { ctx.beginPath(); ctx.roundRect(x, y, w * clamp(frac, 0, 1), 13, 6); ctx.fill(); }
  ctx.fillStyle = '#ffeec4'; ctx.font = 'bold 11px system-ui,sans-serif'; ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 4);
}

export function drawHud(ctx, W, H, game) {
  const f = game.flight;
  const knots = Math.round(f.speed * 1.944);
  const feet = Math.round(f.y * 3.281);
  const deg = headingDeg(f.heading);
  // Top mission strip.
  panel(ctx, W / 2 - 330, 12, 660, 54, 14);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 19px system-ui,sans-serif';
  const ringsDone = game.course.rings.filter((r) => r.taken).length;
  const objective = game.ringIndex < game.course.rings.length
    ? `✉ Ring ${game.ringIndex + 1} of ${game.course.rings.length}`
    : '🛬 Land on the lit water strip!';
  ctx.fillText(`${game.course.stage.name}   ·   ${objective}`, W / 2, 36);
  ctx.fillStyle = '#eaf6fb'; ctx.font = '15px system-ui,sans-serif';
  const mm = Math.floor(Math.max(0, game.timeLeft) / 60), ss = String(Math.floor(Math.max(0, game.timeLeft) % 60)).padStart(2, '0');
  ctx.fillText(`Score ${game.score}    ·    Rings ${ringsDone}/${game.course.rings.length}    ·    Time ${mm}:${ss}    ·    Wind ${Math.round(game.course.stage.wind * 1.944)} kt`, W / 2, 58);
  // Compass tape.
  panel(ctx, W / 2 - 190, 74, 380, 34, 10);
  ctx.save(); ctx.beginPath(); ctx.roundRect(W / 2 - 190, 74, 380, 34, 10); ctx.clip();
  for (let raw = Math.floor((deg - 62) / 5) * 5; raw <= deg + 62; raw += 5) {
    const d = raw - deg;
    const hd = ((raw % 360) + 360) % 360;
    const x = W / 2 + d * 3.1;
    ctx.strokeStyle = 'rgba(255,238,196,0.7)'; ctx.lineWidth = hd % 45 === 0 ? 2.2 : 1;
    ctx.beginPath(); ctx.moveTo(x, 100); ctx.lineTo(x, hd % 45 === 0 ? 86 : 93); ctx.stroke();
    if (hd % 45 === 0) {
      ctx.fillStyle = '#ffeec4'; ctx.font = 'bold 14px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(compassPoint(hd), x, 84 + 14);
    } else if (hd % 30 === 0) {
      ctx.fillStyle = 'rgba(234,246,251,0.85)'; ctx.font = '11px system-ui,sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(String(hd / 10).padStart(2, '0'), x, 98);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffb52e';
  ctx.beginPath(); ctx.moveTo(W / 2 - 8, 74); ctx.lineTo(W / 2 + 8, 74); ctx.lineTo(W / 2, 86); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 15px system-ui,sans-serif'; ctx.textAlign = 'center';
  // Speed + altitude tapes on the sides.
  tape(ctx, 18, H * 0.3, 'SPEED kt', knots, 10, '#7dffb0');
  tape(ctx, W - 92, H * 0.3, 'ALT ft', feet, 200, '#8fd8ff');
  // Heading readout under compass.
  ctx.fillStyle = 'rgba(10,24,34,0.72)';
  ctx.beginPath(); ctx.roundRect(W / 2 - 74, 112, 148, 28, 9); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 17px system-ui,sans-serif';
  ctx.fillText(`HDG ${String(deg).padStart(3, '0')}° ${compassPoint(deg)}`, W / 2, 132);
  // Target marker.
  if (game.target) {
    const cam = game.cam;
    const p = project(cam, game.target.x, game.target.y ?? 6, game.target.z);
    const dist = Math.hypot(game.target.x - f.x, game.target.z - f.z);
    let mx, my, off = false;
    if (p && p.x > 30 && p.x < W - 30 && p.y > 90 && p.y < H - 130) { mx = p.x; my = p.y; }
    else {
      off = true;
      const bearing = Math.atan2(game.target.x - f.x, -(game.target.z - f.z));
      let rel = bearing - f.heading;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      mx = clamp(W / 2 + Math.sin(rel) * W * 0.42, 60, W - 60);
      my = clamp(H * 0.42 - Math.cos(rel) * 60 + (p ? clamp(p.y - H * 0.42, -140, 140) : 0), 130, H - 180);
    }
    ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#ffb52e'; ctx.lineWidth = 3;
    ctx.strokeRect(-13, -13, 26, 26);
    ctx.restore();
    ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 14px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(`${off ? '➤ ' : ''}${Math.round(dist)} m`, mx, my - 24);
  }
  // Bottom instrument panel: lit gauges + bars.
  const pw = 640, ph = 128, px = W / 2 - pw / 2, py = H - ph - 14;
  panel(ctx, px, py, pw, ph, 16);
  gauge(ctx, px + 76, py + 58, 46, f.speed / 110, 'KNOTS', String(knots), '#7dffb0');
  gauge(ctx, px + 196, py + 58, 46, (f.y % 300) / 300, 'ALT ×100ft', String(Math.round(feet / 100)), '#8fd8ff');
  // Artificial horizon.
  const hx = px + 316, hy = py + 58, hr = 46;
  ctx.save();
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.clip();
  ctx.translate(hx, hy); ctx.rotate(-f.roll); ctx.translate(0, f.pitch * 60);
  ctx.fillStyle = '#3d8fc4'; ctx.fillRect(-hr * 1.6, -hr * 1.6, hr * 3.2, hr * 1.6);
  ctx.fillStyle = '#8a6b48'; ctx.fillRect(-hr * 1.6, 0, hr * 3.2, hr * 1.6);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-hr, 0); ctx.lineTo(hr, 0); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,230,180,0.8)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(hx - 26, hy); ctx.lineTo(hx - 8, hy); ctx.lineTo(hx, hy + 7); ctx.lineTo(hx + 8, hy); ctx.lineTo(hx + 26, hy); ctx.stroke();
  ctx.fillStyle = 'rgba(255,233,184,0.75)'; ctx.font = '11px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('HORIZON', hx, hy + hr * 0.8);
  // Bars: throttle / fuel / hull.
  bar(ctx, px + 392, py + 34, 216, f.throttle, `THROTTLE ${Math.round(f.throttle * 100)}%`, '#ffb52e', false);
  bar(ctx, px + 392, py + 68, 216, f.fuel / 100, `FUEL ${Math.round(f.fuel)}%`, '#7dffb0', f.fuel < 22);
  bar(ctx, px + 392, py + 102, 216, f.hull / 100, `HULL ${Math.round(f.hull)}%`, '#8fd8ff', f.hull < 35);
  // Vertical speed + warnings.
  ctx.textAlign = 'left'; ctx.font = 'bold 15px system-ui,sans-serif';
  ctx.fillStyle = '#eaf6fb';
  ctx.fillText(`V/S ${f.vy >= 0 ? '+' : ''}${Math.round(f.vy * 197)} fpm`, 24, H - 44);
  ctx.fillText(f.landed ? 'ON THE WATER' : f.stall ? '' : 'AIRBORNE', 24, H - 20);
  if (f.stall) {
    ctx.fillStyle = Math.sin(performance.now() / 140) > 0 ? '#ff5a4d' : '#ffd98a';
    ctx.font = 'bold 26px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚠ STALL — nose down, add throttle!', W / 2, H * 0.24);
  }
  if (game.warning) {
    ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 21px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(game.warning, W / 2, H * 0.30);
  }
  if (game.toast && game.toastT > 0) {
    ctx.globalAlpha = clamp(game.toastT, 0, 1);
    ctx.fillStyle = '#fff3cf'; ctx.font = 'bold 30px system-ui,sans-serif'; ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 8;
    ctx.fillText(game.toast, W / 2, H * 0.36);
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
  drawMinimap(ctx, W, H, game);
  // Controls hint.
  ctx.fillStyle = 'rgba(234,246,251,0.75)'; ctx.font = '13px system-ui,sans-serif'; ctx.textAlign = 'right';
  ctx.fillText('W/S pitch · A/D bank · R/F throttle · Space flaps · C camera · P pause', W - 18, H - 18);
}

function tape(ctx, x, y, label, value, step, col) {
  panel(ctx, x, y, 74, 190, 12);
  ctx.fillStyle = col; ctx.font = 'bold 12px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, x + 37, y + 20);
  ctx.save(); ctx.beginPath(); ctx.roundRect(x + 4, y + 28, 66, 128, 8); ctx.clip();
  const base = Math.round(value / step) * step;
  for (let k = -4; k <= 4; k++) {
    const v = base + k * step;
    if (v < 0) continue;
    const yy = y + 92 - (v - value) * (128 / (step * 8));
    ctx.fillStyle = k === 0 ? '#fff' : 'rgba(234,246,251,0.75)';
    ctx.font = k === 0 ? 'bold 16px system-ui,sans-serif' : '13px system-ui,sans-serif';
    ctx.fillText(String(Math.max(0, v)), x + 37, yy + 5);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.lineTo(x + 22, yy); ctx.stroke();
  }
  ctx.restore();
  ctx.fillStyle = '#ffb52e';
  ctx.beginPath(); ctx.moveTo(x + 74, y + 92); ctx.lineTo(x + 62, y + 84); ctx.lineTo(x + 62, y + 100); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 19px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(String(value), x + 37, y + 180);
}

function drawMinimap(ctx, W, H, game) {
  const r = 86, cx = W - r - 22, cy = r + 26;
  ctx.fillStyle = 'rgba(16,60,86,0.82)';
  ctx.strokeStyle = 'rgba(255,214,140,0.6)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, 7); ctx.clip();
  const scale = r / 4600;
  for (const isl of game.world.islands) {
    ctx.fillStyle = isl.volcano ? '#7a6a58' : '#4d9e63';
    ctx.beginPath();
    ctx.arc(cx + isl.x * scale, cy + isl.z * scale, Math.max(4, isl.r * scale), 0, 7);
    ctx.fill();
    if (isl.volcano) { ctx.fillStyle = '#ff8a3d'; ctx.beginPath(); ctx.arc(cx + isl.x * scale, cy + isl.z * scale, 3.4, 0, 7); ctx.fill(); }
  }
  game.course.rings.forEach((ring, i) => {
    if (ring.taken) return;
    ctx.fillStyle = i === game.ringIndex ? '#ffb52e' : 'rgba(140,225,255,0.85)';
    ctx.beginPath(); ctx.arc(cx + ring.x * scale, cy + ring.z * scale, i === game.ringIndex ? 5 : 3.4, 0, 7); ctx.fill();
  });
  const s = game.course.strip;
  ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx + (s.x - Math.sin(s.heading) * s.len / 2) * scale, cy + (s.z + Math.cos(s.heading) * s.len / 2) * scale);
  ctx.lineTo(cx + (s.x + Math.sin(s.heading) * s.len / 2) * scale, cy + (s.z - Math.cos(s.heading) * s.len / 2) * scale);
  ctx.stroke();
  // Plane arrow.
  const f = game.flight;
  ctx.save();
  ctx.translate(cx + f.x * scale, cy + f.z * scale);
  ctx.rotate(f.heading);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = '#ffeec4'; ctx.font = 'bold 13px system-ui,sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - r + 16);
  ctx.fillText('CHART', cx, cy + r + 18);
}

function drawRain(ctx, W, H, game) {
  if (!game.course.stage.rain) return;
  ctx.strokeStyle = 'rgba(200,225,245,0.4)'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let k = 0; k < 130; k++) {
    const x = ((k * 173 + game.time * 900) % (W + 120)) - 60;
    const y = ((k * 271 + game.time * 1500) % (H + 80)) - 40;
    ctx.moveTo(x, y); ctx.lineTo(x - 9, y + 26);
  }
  ctx.stroke();
}

export function drawScene(ctx, W, H, game) {
  drawSky(ctx, W, H, game);
  game.cam = makeCamera(game, W, H);
  drawTerrain(ctx, game.cam, game);
  drawStrip(ctx, game.cam, game);
  drawProps(ctx, game.cam, game);
  drawRings(ctx, game.cam, game);
  drawPlane(ctx, W, H, game);
  drawRain(ctx, W, H, game);
  // Soft vignette.
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.95);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(4,14,22,0.34)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

function overlayBox(ctx, W, H, w, h) {
  ctx.fillStyle = 'rgba(6,18,28,0.58)'; ctx.fillRect(0, 0, W, H);
  panel(ctx, W / 2 - w / 2, H / 2 - h / 2, w, h, 22);
}

export function drawTitle(ctx, W, H, game) {
  drawScene(ctx, W, H, game);
  ctx.fillStyle = 'rgba(6,18,28,0.34)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 14;
  ctx.fillStyle = '#ffd98a'; ctx.font = `bold ${Math.min(76, W * 0.062)}px Georgia,serif`;
  ctx.fillText('POSTHORN PEAKS', W / 2, H * 0.20);
  ctx.fillStyle = '#fff3cf'; ctx.font = `italic ${Math.min(30, W * 0.026)}px Georgia,serif`;
  ctx.fillText('— Seaplane Mail Run —', W / 2, H * 0.20 + 44);
  ctx.shadowBlur = 0;
  panel(ctx, W / 2 - 360, H * 0.435, 720, 240, 18);
  ctx.fillStyle = '#eaf6fb'; ctx.font = '18px system-ui,sans-serif';
  const lines = [
    'Fly the mail seaplane over a volcanic archipelago.',
    'Thread every glowing ring in order, then splash down',
    'gently on the lit water strip. Three stages: morning,',
    'cinder sunset, and a storm squall with gusting wind.',
    '',
    'W/S or ↑/↓ pitch · A/D or ←/→ bank · R/F throttle',
    'Mouse: hold + move to steer · Wheel: throttle',
    'Space flaps/brake · E boost · C camera · P pause · M mute',
  ];
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, H * 0.435 + 40 + i * 25));
  const pulse = 0.72 + Math.sin(game.time * 4) * 0.28;
  ctx.fillStyle = `rgba(255,213,110,${pulse})`; ctx.font = 'bold 27px system-ui,sans-serif';
  ctx.fillText('Press ENTER or click to take off ✉', W / 2, H * 0.435 + 240 + 48);
  if (game.best > 0) {
    ctx.fillStyle = '#cfe8f2'; ctx.font = '16px system-ui,sans-serif';
    ctx.fillText(`Best score so far: ${game.best}`, W / 2, H * 0.435 + 240 + 80);
  }
}

export function drawPause(ctx, W, H, game) {
  drawScene(ctx, W, H, game);
  drawHud(ctx, W, H, game);
  overlayBox(ctx, W, H, 520, 300);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 44px Georgia,serif';
  ctx.fillText('PAUSED', W / 2, H / 2 - 78);
  ctx.fillStyle = '#eaf6fb'; ctx.font = '18px system-ui,sans-serif';
  ctx.fillText(game.course.stage.name, W / 2, H / 2 - 36);
  ctx.fillText('P or Esc — resume', W / 2, H / 2 + 8);
  ctx.fillText('R / F — throttle · Space — flaps · C — camera', W / 2, H / 2 + 42);
  ctx.fillText('Q — quit to title', W / 2, H / 2 + 76);
}

export function drawEnd(ctx, W, H, game) {
  drawScene(ctx, W, H, game);
  overlayBox(ctx, W, H, 640, 420);
  ctx.textAlign = 'center';
  const won = game.state === 'won';
  ctx.fillStyle = won ? '#7dffb0' : '#ff9a8a'; ctx.font = 'bold 48px Georgia,serif';
  ctx.fillText(won ? 'MAIL DELIVERED! ✉' : game.endTitle, W / 2, H / 2 - 128);
  ctx.fillStyle = '#eaf6fb'; ctx.font = '19px system-ui,sans-serif';
  ctx.fillText(game.endSub, W / 2, H / 2 - 84);
  ctx.font = '18px system-ui,sans-serif';
  const rows = [
    `Final score`, `${game.score}`,
    `Stages completed`, `${game.stagesDone} / 3`,
    `Rings threaded`, `${game.totalRings}`,
    `Distance flown`, `${(game.totalDistance / 1000).toFixed(1)} km`,
    `Best score`, `${Math.max(game.best, game.score)}`,
  ];
  for (let i = 0; i < rows.length; i += 2) {
    ctx.textAlign = 'right'; ctx.fillStyle = '#cfe8f2';
    ctx.fillText(rows[i], W / 2 - 18, H / 2 - 34 + (i / 2) * 34);
    ctx.textAlign = 'left'; ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 20px system-ui,sans-serif';
    ctx.fillText(rows[i + 1], W / 2 + 18, H / 2 - 34 + (i / 2) * 34);
    ctx.font = '18px system-ui,sans-serif';
  }
  ctx.textAlign = 'center';
  const pulse = 0.72 + Math.sin(game.time * 4) * 0.28;
  ctx.fillStyle = `rgba(255,213,110,${pulse})`; ctx.font = 'bold 24px system-ui,sans-serif';
  ctx.fillText('Press ENTER to fly again', W / 2, H / 2 + 168);
}

export function drawStageCard(ctx, W, H, game) {
  drawScene(ctx, W, H, game);
  drawHud(ctx, W, H, game);
  overlayBox(ctx, W, H, 680, 320);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd98a'; ctx.font = 'bold 42px Georgia,serif';
  ctx.fillText(game.course.stage.name, W / 2, H / 2 - 76);
  ctx.fillStyle = '#eaf6fb'; ctx.font = '19px system-ui,sans-serif';
  ctx.fillText(game.course.stage.sub, W / 2, H / 2 - 30);
  ctx.fillText(`${game.course.rings.length} rings, then land on the water strip.`, W / 2, H / 2 + 12);
  ctx.fillText(`Wind ${Math.round(game.course.stage.wind * 1.944)} kt${game.course.stage.rain ? ' · rain squalls' : ''} · ${Math.round(game.course.stage.timeLimit / 60)} minutes of daylight`, W / 2, H / 2 + 46);
  const pulse = 0.72 + Math.sin(game.time * 4) * 0.28;
  ctx.fillStyle = `rgba(255,213,110,${pulse})`; ctx.font = 'bold 24px system-ui,sans-serif';
  ctx.fillText('Press ENTER to take off', W / 2, H / 2 + 112);
}
