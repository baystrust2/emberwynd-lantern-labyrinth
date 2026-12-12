// Emberwynd — Lantern Labyrinth: the make.fun entry program (Node 22, standard library
// only). The game itself is the static site under game/ (48 mazes, 6 worlds, 4 modes,
// no network, no library); this program hands it in. It copies game/ and screenshots/
// beside this file into the output directory and writes dossier.json with the vendored
// make.fun library — the summary the judge reads, screenshots first, then a source outline.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Playtest:   node serve.ts  then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps, mirrored so a local run refuses exactly what the grader would refuse:
// dossier text 160 KiB, at most 4 screenshots of 256 KiB, game/ at most 993 entries / 48 MiB.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function countTree(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = countTree(path);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += statSync(path).size;
    }
  }
  return { files, bytes };
}

// Sanity-report before copying: a missing index.html or an empty screenshots/ folder is
// the kind of mistake that costs a whole submission round, so say it plainly and stop.
const gameDir = join(here, 'game');
if (!existsSync(join(gameDir, 'index.html'))) {
  console.error('main.ts: game/index.html is missing — nothing to hand in.');
  process.exit(1);
}
const shotsDir = join(here, 'screenshots');
const shots = existsSync(shotsDir) ? readdirSync(shotsDir).filter((n) => !n.startsWith('.')) : [];
if (shots.length < 3 || shots.length > 4) {
  console.error(`main.ts: screenshots/ holds ${shots.length} images; the entry needs 3 or 4.`);
  process.exit(1);
}
const gameStats = countTree(gameDir);
console.log(`Emberwynd: game/ has ${gameStats.files} files (${gameStats.bytes} bytes), ${shots.length} screenshots.`);

mkdirSync(out, { recursive: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`Emberwynd: dossier.json written (${dossier.length} bytes). Entry ready.`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: buildDossier refused this entry: ${err.message}`);
  console.error('Fix the named cap, re-run locally, and only then bundle and submit.');
  process.exitCode = 1;
}
