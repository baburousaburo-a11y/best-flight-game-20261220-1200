// Posthorn Peaks — Seaplane Mail Run, entry program (Node 22, stdlib only).
// The playable game is the static game/ folder beside this file (plain
// canvas + ES modules, no network, no build step). This program copies
// game/ and screenshots/ into the output directory (MAKEFUN_OUTPUT_DIR
// locally, /output in the grader) and writes dossier.json there using the
// vendored make.fun library, under the same caps the scorer applies.
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play locally: node serve.ts   then open http://localhost:8080
// The copy is verbatim on purpose: what the judge opens offline is exactly
// the tree in this repository, screenshots and all, nothing generated.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// Caps mirror the scorer's gate: dossier text budget, at most 4 screenshots
// of 256 KiB, game tree file/byte/path limits (993 entries leaves room for
// screenshots/ and dossier.json inside the grader's 1000-entry output cap).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('dossier.json written to', out);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; list every problem so a local
  // run shows all fixes needed at once, then fail.
  console.error(refusalReport(out, caps, err));
  process.exitCode = 1;
}

// ---- refusal reporting ---------------------------------------------------
// Walk the copied tree the way buildDossier does and name each broken rule.
function refusalReport(dir: string, caps: DossierCaps, first: Error): string {
  const found: string[] = [];
  const n = (v: number): string => v.toLocaleString('en-US');
  const isDir = (p: string): boolean => {
    try { return lstatSync(p).isDirectory(); } catch { return false; }
  };
  const gameDir = join(dir, 'game');
  if (!isDir(gameDir)) {
    found.push('dossier: game/ is missing or not a directory');
  } else {
    let entries = 0, bytes = 0;
    const stack = [''];
    let indexBytes = -1;
    while (stack.length > 0) {
      const rel = stack.pop()!;
      let listing;
      try { listing = readdirSync(rel === '' ? gameDir : join(gameDir, rel), { withFileTypes: true }); }
      catch { found.push(`dossier: game/${rel} cannot be read`); continue; }
      for (const e of listing) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        entries++;
        if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? GAME_PATH_MAX_BYTES)) {
          found.push(`dossier cap: game/${path} path too long`);
        }
        const st = lstatSync(join(gameDir, path));
        if (st.isDirectory()) stack.push(path);
        else if (st.isFile()) {
          bytes += st.size;
          if (path === 'index.html') indexBytes = st.size;
        } else found.push(`dossier: game/${path} is a link or special file`);
      }
    }
    if (entries > (caps.game_max_files ?? Infinity)) found.push(`dossier cap: game/ has ${n(entries)} entries (max ${n(caps.game_max_files!)})`);
    if (bytes > (caps.game_max_bytes ?? Infinity)) found.push(`dossier cap: game/ is ${n(bytes)} bytes (max ${n(caps.game_max_bytes!)})`);
    if (indexBytes < 0) found.push('dossier: game/index.html is missing');
    else if (indexBytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: game/index.html is ${n(indexBytes)} bytes (max ${n(INDEX_HTML_MAX_BYTES)})`);
  }
  const shotsDir = join(dir, 'screenshots');
  const maxShots = Math.min(caps.screenshots?.max ?? DOSSIER_MAX_IMAGES, DOSSIER_MAX_IMAGES);
  const maxShotBytes = Math.min(caps.screenshots?.max_bytes ?? DOSSIER_MAX_BYTES, DOSSIER_MAX_BYTES);
  if (!isDir(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory');
  } else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name).sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image');
    if (shots.length > maxShots) found.push(`dossier cap: screenshots/ has ${shots.length} files (max ${maxShots})`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      const size = lstatSync(path).size;
      if (size > maxShotBytes) found.push(`dossier cap: screenshots/${name} is ${n(size)} bytes (max ${n(maxShotBytes)})`);
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try { readSync(fd, head, 0, 8, 0); } finally { closeSync(fd); }
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither PNG nor JPEG`);
      }
    }
  }
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length} problem${found.length === 1 ? '' : 's'}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${first.message})`,
  ].join('\n');
}
