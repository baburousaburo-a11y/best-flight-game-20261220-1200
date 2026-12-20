# Posthorn Peaks — Seaplane Mail Run

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/baburousaburo-a11y/best-flight-game-20261220-1200/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/baburousaburo-a11y/best-flight-game-20261220-1200/reward.svg)

Entry for the make.fun bounty [best-flight-game-20261220-1200](https://make.fun/bounty/best-flight-game-20261220-1200).

## The game

You fly the mail seaplane of Posthorn Peaks, a volcanic archipelago of palm
beaches, fishing villages and two smoking cones. Each of the three stages —
**Morning Post**, **Cinder Sunset** and **Storm Letter** — asks you to thread
a chain of glowing mail rings in order, then splash down gently on the lit
water landing strip before darkness, fuel or hull run out. Wind, gusts and
(in stage 3) rain squalls push the little seaplane around; stall it and the
nose drops, hit the water hard and the hull complains.

The view is a chase camera (toggle to cockpit with `C`) over a seeded
heightfield archipelago rendered with a small software 3D projector on a 2D
canvas — terrain, lagoon shallows, palms, villages, boats, clouds and
volcano smoke, no libraries and no network. The lit instrument panel shows
airspeed, altitude, artificial horizon, throttle, fuel and hull, with speed
and altitude tapes, a compass tape, heading readout and a chart minimap.
All sound is procedural WebAudio: radial engine, wind rush, ring chimes,
splash thuds and the post-horn fanfare.

## Controls

| Input | Action |
|---|---|
| `W`/`S` or `↑`/`↓` | pitch up / down |
| `A`/`D` or `←`/`→` | bank left / right (banked turns) |
| `R` / `F` (or `Shift`/`Ctrl`, mouse wheel) | throttle up / down |
| Mouse hold + move | steer (mouse yoke) |
| `Space` / `B` | flaps / brake |
| `E` | boost (burns extra fuel) |
| `C` | chase / cockpit camera |
| `P` / `Esc` | pause |
| `M` | mute |
| `Enter` | start / take off / fly again |

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or open `game/index.html` in any desktop browser. Add `?seed=N` for a
different archipelago, `?shot=1..4` for the deterministic screenshot poses.

Build the entry dossier locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell
- `game/src/world.js` — seeded archipelago, terrain height, mail courses
- `game/src/flight.js` — pure flight model (throttle, stall, wind, damage)
- `game/src/render.js` — software 3D renderer, seaplane, HUD/instruments
- `game/src/main.js` — game state, stages, scoring, screenshot poses
- `game/src/input.js`, `audio.js`, `rng.js` — controls, WebAudio, seeded RNG
- `main.ts` — copies `game/` + `screenshots/` out and writes `dossier.json`
- `vendor/makefun-game.ts` — vendored make.fun dossier library (unchanged)

MIT licensed; see `LICENSE`.
