// The volcanic archipelago of Posthorn Peaks: seeded islands, two smoking
// volcanoes, palm beaches, villages, clouds and the three mail courses.
// World units are metres; x east, z south, y up. Sea level is y = 0.
import { makeRng, rngRange, smoothNoise, clamp } from './rng.js';

export const WORLD_R = 5200; // playable radius before the turn-back warning

const ISLAND_DEFS = [
  // x, z, radius, peak height, volcano?
  [0, -900, 1500, 210, true],      // Mount Posthorn, the big smoking cone
  [-2100, 600, 1050, 130, false],  // Turtleback Isle
  [2300, 900, 1150, 150, true],    // Little Cinder
  [-1500, -2600, 900, 105, false],
  [1900, -2500, 980, 118, false],
  [200, 2400, 1250, 96, false],    // home lagoon island
  [-3200, -1400, 760, 82, false],
  [3400, -900, 820, 88, false],
  [-900, 3600, 700, 64, false],
  [1500, 3800, 760, 72, false],
];

export function buildWorld(seed) {
  const rng = makeRng(seed * 7919 + 13);
  const islands = ISLAND_DEFS.map(([x, z, r, h, volcano], i) => ({
    x: x + rngRange(rng, -120, 120), z: z + rngRange(rng, -120, 120),
    r, h, volcano, seedOff: i * 37 + seed,
  }));
  // Villages: clusters of huts on low ground near beaches.
  const villages = [];
  for (const isl of islands) {
    const n = isl.volcano ? 2 : 3;
    for (let k = 0; k < n; k++) {
      const ang = rngRange(rng, 0, Math.PI * 2);
      const dist = isl.r * rngRange(rng, 0.55, 0.8);
      villages.push({ x: isl.x + Math.cos(ang) * dist, z: isl.z + Math.sin(ang) * dist, huts: 5 + Math.floor(rng() * 6), rot: rngRange(rng, 0, 6.28) });
    }
  }
  // Palms scattered by rejection sampling on beach-height ground.
  const palms = [];
  let guard = 0;
  while (palms.length < 340 && guard++ < 6000) {
    const isl = islands[Math.floor(rng() * islands.length)];
    const ang = rngRange(rng, 0, Math.PI * 2), dist = isl.r * Math.sqrt(rng());
    const x = isl.x + Math.cos(ang) * dist, z = isl.z + Math.sin(ang) * dist;
    const h = terrainHeight({ islands, seed }, x, z);
    if (h > 2 && h < 46) palms.push({ x, z, h, s: rngRange(rng, 0.8, 1.5), lean: rngRange(rng, -0.25, 0.25) });
  }
  // Clouds: soft billboards drifting with the wind.
  const clouds = [];
  for (let i = 0; i < 90; i++) {
    clouds.push({
      x: rngRange(rng, -WORLD_R, WORLD_R), z: rngRange(rng, -WORLD_R, WORLD_R),
      y: rngRange(rng, 330, 620), s: rngRange(rng, 120, 340), puff: 3 + Math.floor(rng() * 4),
    });
  }
  // Boats bobbing on the lagoon.
  const boats = [];
  for (let i = 0; i < 14; i++) {
    boats.push({ x: rngRange(rng, -3600, 3600), z: rngRange(rng, -3600, 3600), rot: rngRange(rng, 0, 6.28), hue: Math.floor(rng() * 4) });
  }
  return { seed, islands, villages, palms, clouds, boats };
}

// Height of land (or seabed, negative) at a point. Pure and cheap enough to
// call for every terrain vertex each frame.
export function terrainHeight(world, x, z) {
  let h = -26;
  for (const isl of world.islands) {
    const dx = x - isl.x, dz = z - isl.z;
    const d2 = dx * dx + dz * dz;
    const rr = isl.r * 1.55;
    if (d2 > rr * rr) continue;
    const d = Math.sqrt(d2) / isl.r; // 0 centre .. 1 shore-ish
    let base;
    if (isl.volcano) {
      // Steep cone with a crater dip at the summit.
      base = isl.h * Math.pow(Math.max(0, 1 - d), 1.35);
      const crater = Math.exp(-d2 / (isl.r * 0.16) ** 2) * isl.h * 0.24;
      base -= crater;
    } else {
      base = isl.h * Math.pow(Math.max(0, 1 - d * d), 1.15);
    }
    const detail = (smoothNoise(x / 260 + isl.seedOff, z / 260, world.seed) - 0.5) * 34 * clamp(base / 60, 0, 1)
      + (smoothNoise(x / 74, z / 74 + isl.seedOff, world.seed + 5) - 0.5) * 9 * clamp(base / 30, 0, 1);
    h = Math.max(h, base + detail - 14);
  }
  return h;
}

export function isWater(world, x, z) { return terrainHeight(world, x, z) < 0.5; }

// ---- Mail courses -------------------------------------------------------
// Each stage: a chain of glowing rings, then a water landing strip.
// Ring headings follow the course so the pilot threads them in order.
export const STAGES = [
  {
    name: 'Stage 1 · Morning Post', sub: 'Deliver the dawn mail around Mount Posthorn',
    sky: ['#7ec8e8', '#cfeef7', '#fdf3d8'], sun: 0.55, fog: '#cfe8f2',
    wind: 2.5, windDir: 0.7, gust: 0.6, rain: 0, timeLimit: 240,
    start: { x: 200, z: 3050, y: 150, heading: 0 }, // heading north (-z is PI? see flight.js)
    rings: [
      [120, 2350, 150], [-420, 1650, 190], [-950, 900, 230], [-700, 150, 280],
      [-60, -260, 320], [760, -420, 260], [1250, 250, 190],
    ],
    strip: { x: 800, z: 1100, heading: 2.4 },
  },
  {
    name: 'Stage 2 · Cinder Sunset', sub: 'Evening parcels past Little Cinder — mind the crosswind',
    sky: ['#3d5a8f', '#e88a5a', '#ffd9a0'], sun: 0.16, fog: '#e8b08a',
    wind: 7, windDir: 2.4, gust: 2.2, rain: 0, timeLimit: 260,
    start: { x: 1450, z: 1750, y: 160, heading: 0.35 },
    rings: [
      [1900, 1050, 200], [2450, 420, 300], [2950, -250, 360], [2500, -1050, 320],
      [1750, -1400, 260], [1050, -950, 300], [650, -250, 240], [900, 550, 180],
    ],
    strip: { x: 0, z: 1050, heading: 2.6 },
  },
  {
    name: 'Stage 3 · Storm Letter', sub: 'One last letter through the squall — rain, gusts, low light',
    sky: ['#26364d', '#54677f', '#93a5b5'], sun: 0.35, fog: '#7d8fa3',
    wind: 11, windDir: -1.1, gust: 5, rain: 1, timeLimit: 300,
    start: { x: 500, z: 2100, y: 170, heading: 0 },
    rings: [
      [-150, 1400, 210], [-1050, 950, 260], [-1850, 350, 320], [-2150, -650, 300],
      [-1450, -1450, 350], [-450, -1750, 380], [650, -1650, 330], [1450, -950, 270], [1750, -50, 200],
    ],
    strip: { x: 900, z: 950, heading: -0.6 },
  },
];

export function buildCourse(stageIndex) {
  const st = STAGES[stageIndex];
  const rings = st.rings.map(([x, z, y], i) => {
    const prev = i === 0 ? st.start : { x: st.rings[i - 1][0], z: st.rings[i - 1][1] };
    const next = i === st.rings.length - 1 ? st.strip : { x: st.rings[i + 1][0], z: st.rings[i + 1][1] };
    const heading = Math.atan2(next.x - prev.x, -(next.z - prev.z));
    return { x, z, y, r: 34, heading, taken: false, id: i };
  });
  return { stage: st, rings, strip: { ...st.strip, len: 520, wid: 46 } };
}
