// Pure flight model for the mail seaplane: arcade-honest physics with
// throttle, pitch, banked turns, stall, wind, fuel and hull damage.
// No DOM here, so the playtest script can import and simulate it in Node.
import { clamp, wrapAngle } from './rng.js';
import { terrainHeight } from './world.js';

export const PLANE = {
  maxSpeed: 88,        // m/s at full throttle, level
  stallSpeed: 26,      // below this the nose drops
  cruiseThrottle: 0.62,
  turnRate: 0.85,      // rad/s at full bank
  pitchRate: 0.75,
  fuelBurn: 0.55,      // units/s at full throttle
};

export function newFlight(start) {
  return {
    x: start.x, z: start.z, y: start.y,
    heading: start.heading, pitch: 0, roll: 0,
    speed: 52, throttle: PLANE.cruiseThrottle,
    fuel: 100, hull: 100, vy: 0, landed: false, crashed: false,
    stall: false, splash: 0, distance: 0,
  };
}

// controls: {pitch -1..1 (up positive), roll -1..1, throttleDelta, brake}
export function stepFlight(f, controls, env, dt) {
  if (f.crashed) return [];
  const events = [];
  dt = Math.min(dt, 0.05);

  // Throttle lever.
  f.throttle = clamp(f.throttle + (controls.throttleDelta || 0) * dt, 0, 1);
  if (f.fuel <= 0) f.throttle = Math.max(0, f.throttle - dt * 0.4);
  f.fuel = Math.max(0, f.fuel - PLANE.fuelBurn * f.throttle * dt * (controls.boost ? 1.8 : 1));

  // Pitch and roll ease toward the pilot's input; roll drives the turn.
  const authority = clamp(f.speed / 45, 0.35, 1.15);
  f.pitch += ((controls.pitch || 0) * 0.52 * authority - f.pitch) * Math.min(1, dt * 3.2);
  f.roll += ((controls.roll || 0) * 0.95 - f.roll) * Math.min(1, dt * 3.6);
  f.heading = wrapAngle(f.heading + Math.sin(f.roll) * PLANE.turnRate * authority * dt * (52 / Math.max(30, f.speed)) * 1.35);

  // Airspeed: engine pulls toward throttle speed, climbing bleeds it,
  // diving gains it, flaps/brake shed it, banking drags a little.
  const target = 14 + f.throttle * (PLANE.maxSpeed - 14) * (controls.boost ? 1.18 : 1);
  f.speed += (target - f.speed) * dt * 0.55;
  f.speed -= Math.sin(f.pitch) * 26 * dt;
  f.speed -= Math.abs(Math.sin(f.roll)) * 3.2 * dt;
  if (controls.brake) f.speed -= 22 * dt;
  f.speed = clamp(f.speed, 8, 118);

  f.stall = f.speed < PLANE.stallSpeed && !f.landed;
  let climb = Math.sin(f.pitch) * f.speed;
  if (f.stall) climb -= (PLANE.stallSpeed - f.speed) * 0.85; // mushy sink
  // Lift also fades in a steep bank.
  climb -= Math.abs(Math.sin(f.roll)) * 4.5;
  f.vy += (climb - f.vy) * Math.min(1, dt * 2.4);

  // Wind: steady flow plus a gusting component the caller phases in.
  const gust = Math.sin(env.time * 0.9 + env.gustPhase) * env.gust;
  const windSpeed = env.wind + gust;
  const wx = Math.sin(env.windDir) * windSpeed;
  const wz = -Math.cos(env.windDir) * windSpeed;
  const turb = env.rain ? Math.sin(env.time * 7.3) * 1.6 : Math.sin(env.time * 5.1) * env.gust * 0.35;

  const fx = Math.sin(f.heading), fz = -Math.cos(f.heading);
  const groundSpeed = f.speed * Math.cos(f.pitch);
  f.x += (fx * groundSpeed + wx) * dt;
  f.z += (fz * groundSpeed + wz) * dt;
  f.y += (f.vy + turb * dt * 8) * dt;
  f.distance += f.speed * dt;
  f.splash = Math.max(0, f.splash - dt * 2);

  // Ground / water contact.
  const ground = terrainHeight(env.world, f.x, f.z);
  const floorY = Math.max(ground, 0) + 3.2; // pontoon height
  if (f.y <= floorY) {
    const onWater = ground < 0.5;
    // A banked pontoon only bites at speed; slow and banked just wallows.
    const hard = f.vy < -9 || (Math.abs(f.roll) > 0.55 && f.speed > 42) || f.speed > 62;
    if (!onWater || hard) {
      const dmg = clamp((-f.vy - 4) * 4 + (f.speed - 45) * 0.7 + (onWater ? 0 : 38), 8, 100);
      f.hull -= dmg;
      events.push({ type: onWater ? 'hard-splash' : 'ground-hit', damage: Math.round(dmg) });
      f.y = floorY + 6; f.vy = Math.abs(f.vy) * 0.3; f.speed *= 0.72; f.splash = 1;
      if (f.hull <= 0) { f.hull = 0; f.crashed = true; events.push({ type: 'crashed' }); }
    } else {
      // A gentle water touchdown: skim, slow down, maybe stop.
      f.y = floorY; f.vy = 0; f.splash = Math.min(1, f.speed / 40);
      f.speed = Math.max(0, f.speed - 26 * dt);
      f.pitch *= 0.9; f.roll *= 0.9;
      if (f.speed < 13) {
        if (!f.landed) events.push({ type: 'landed' });
        f.landed = true;
      }
    }
  } else if (f.y > floorY + 14) {
    f.landed = false;
  }
  if (f.y > 950) { f.y = 950; f.vy = Math.min(f.vy, 0); }
  return events;
}

// Did the plane just thread this ring? Checks the crossing of the ring
// plane between the previous and current position, within the hoop radius.
export function ringCrossing(prev, now, ring) {
  const nx = Math.sin(ring.heading), nz = -Math.cos(ring.heading);
  const dPrev = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
  const dNow = (now.x - ring.x) * nx + (now.z - ring.z) * nz;
  if (dPrev === 0 || Math.sign(dPrev) === Math.sign(dNow)) return null;
  const t = Math.abs(dPrev) / (Math.abs(dPrev) + Math.abs(dNow));
  const cx = prev.x + (now.x - prev.x) * t;
  const cy = prev.y + (now.y - prev.y) * t;
  const cz = prev.z + (now.z - prev.z) * t;
  const off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
  return { through: off <= ring.r, off, centred: off <= ring.r * 0.38 };
}

// Is a touchdown point inside the floating landing strip?
export function onStrip(f, strip) {
  const dx = f.x - strip.x, dz = f.z - strip.z;
  const along = dx * Math.sin(strip.heading) - dz * Math.cos(strip.heading);
  const across = dx * Math.cos(strip.heading) + dz * Math.sin(strip.heading);
  const headingErr = Math.abs(wrapAngle(f.heading - strip.heading));
  return {
    inside: Math.abs(along) <= strip.len / 2 && Math.abs(across) <= strip.wid / 2,
    aligned: headingErr < 0.45 || headingErr > Math.PI - 0.45,
    along, across,
  };
}

export function bearingTo(f, tx, tz) {
  return wrapAngle(Math.atan2(tx - f.x, -(tz - f.z)) - f.heading);
}
export function distanceTo(f, tx, tz) { return Math.hypot(tx - f.x, tz - f.z); }
