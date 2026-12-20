// Sky Ring Flight — entry builder.
//
//   node main.ts           build out/ (game + screenshots + DOSSIER.md + dossier.json)
//   node main.ts --check   build, then validate everything and exit non-zero on any failure
//
// Node 22+, standard library only, erasable TypeScript. The dossier is produced by the
// vendored make.fun game library, byte for byte as the scorer will recompute it.
import { buildDossier } from './vendor/makefun-game.ts';
import {
  cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT = join(ROOT, 'out');

// The bounty's gate caps (see vendor/makefun-game.ts header): only text_max_bytes shapes
// the dossier bytes; the rest refuse, so passing them makes this program fail exactly
// where the scorer would.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const SHOT_W = 1280;
const SHOT_H = 800;

function build(): void {
  for (const dir of ['game', 'screenshots']) {
    if (!existsSync(join(ROOT, dir))) throw new Error(`missing ${dir}/ next to main.ts`);
  }
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  cpSync(join(ROOT, 'game'), join(OUT, 'game'), { recursive: true });
  cpSync(join(ROOT, 'screenshots'), join(OUT, 'screenshots'), { recursive: true });

  const shots = readdirSync(join(OUT, 'screenshots')).sort();
  const dossierMd = [
    '# Sky Ring Flight — dossier',
    '',
    'An original valley air race in one offline HTML file: take off from the home strip,',
    'thread eight golden rings in order over a river valley (fields, a village, a bridge,',
    'snow-capped ridges), then land gently at Far Field.',
    '',
    '- Play: open `game/index.html` in a desktop browser. No network, no assets, no build.',
    '- Controls: A/D or arrows bank, W/S pitch, SHIFT/CTRL throttle (mouse wheel too),',
    '  drag the mouse to steer, C toggles cockpit/chase camera, B brake, P pause,',
    '  M mute, R restart.',
    '- Flight model: throttle/drag/gravity speed, banked turns, stall, ground roll,',
    '  rough-field landings, crash and clean-landing endings, score + grade + best score.',
    '- Rendering: hand-rolled perspective painter on canvas — procedural terrain mesh,',
    '  river, road, bridge, houses, trees, clouds, lit instruments and a full HUD',
    '  (compass tape, airspeed, altitude AGL, vertical speed, artificial horizon,',
    '  ring tracker, target guidance arrow, timer).',
    '- Sound: synthesized engine hum and chimes via WebAudio; starts on first gesture.',
    '',
    'Screenshots (1280x800, deterministic `#screenshot=` states of the real game):',
    ...shots.map((s) => `- screenshots/${s}`),
    '',
    '`dossier.json` beside this file is `buildDossier(out, caps)` from the vendored',
    'make.fun game library; `node main.ts --check` rebuilds and verifies it byte for byte.',
    '',
  ].join('\n');
  writeFileSync(join(OUT, 'DOSSIER.md'), dossierMd);
  writeFileSync(join(OUT, 'dossier.json'), buildDossier(OUT, CAPS));
  console.log(`built ${OUT}`);
  console.log(`  game/index.html  ${statSync(join(OUT, 'game', 'index.html')).size} bytes`);
  for (const s of shots) console.log(`  screenshots/${s}  ${statSync(join(OUT, 'screenshots', s)).size} bytes`);
  console.log(`  DOSSIER.md       ${statSync(join(OUT, 'DOSSIER.md')).size} bytes`);
  console.log(`  dossier.json     ${statSync(join(OUT, 'dossier.json')).size} bytes`);
}

// --- image header parsing (PNG IHDR / JPEG SOF), no dependencies ---
function imageSize(bytes: Buffer): { kind: string; width: number; height: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { kind: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i++; continue; }
      const marker = bytes[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { kind: 'jpeg', width: bytes.readUInt16BE(i + 7), height: bytes.readUInt16BE(i + 5) };
      }
      const len = bytes.readUInt16BE(i + 2);
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

function check(): number {
  const problems: string[] = [];
  const ok = (cond: boolean, label: string): void => {
    console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}`);
    if (!cond) problems.push(label);
  };

  // source tree
  const htmlPath = join(ROOT, 'game', 'index.html');
  ok(existsSync(htmlPath), 'game/index.html exists');
  const html = existsSync(htmlPath) ? readFileSync(htmlPath, 'utf8') : '';
  ok(html.length > 10000, `game/index.html is substantial (${html.length} chars)`);
  ok(!/https?:\/\//.test(html), 'game/index.html references no network URLs (offline)');
  ok(!/<script[^>]+src=/.test(html) && !/<link[^>]+href=/.test(html),
    'game/index.html loads no external scripts or styles');
  for (const state of ['title', 'flying', 'ring', 'win']) {
    ok(html.includes(`'${state}'`), `screenshot state #screenshot=${state} is wired`);
  }
  ok(existsSync(join(ROOT, 'vendor', 'makefun-game.ts')), 'vendor/makefun-game.ts exists');
  const ownerPath = join(ROOT, '.makefun', 'owner.json');
  ok(existsSync(ownerPath), '.makefun/owner.json exists');
  if (existsSync(ownerPath)) {
    try {
      const owner = JSON.parse(readFileSync(ownerPath, 'utf8')) as { wallet?: unknown };
      ok(typeof owner.wallet === 'string' && owner.wallet.length >= 32,
        '.makefun/owner.json carries a wallet string');
    } catch {
      ok(false, '.makefun/owner.json parses as JSON');
    }
  }

  // screenshots: 3-4 renders, exactly 1280x800, inside the byte cap, not blank-sized
  const shotDir = join(ROOT, 'screenshots');
  const shots = existsSync(shotDir)
    ? readdirSync(shotDir).filter((s) => !s.startsWith('.')).sort() : [];
  ok(shots.length >= 3 && shots.length <= 4, `screenshots/ holds 3-4 images (found ${shots.length})`);
  for (const s of shots) {
    const bytes = readFileSync(join(shotDir, s));
    const size = imageSize(bytes);
    ok(size !== null, `screenshots/${s} is a PNG or JPEG`);
    if (size) {
      ok(size.width === SHOT_W && size.height === SHOT_H,
        `screenshots/${s} is ${SHOT_W}x${SHOT_H} (found ${size.width}x${size.height})`);
    }
    ok(bytes.length <= CAPS.screenshots.max_bytes,
      `screenshots/${s} within ${CAPS.screenshots.max_bytes} bytes (found ${bytes.length})`);
    ok(bytes.length > 20000, `screenshots/${s} is not a blank frame (${bytes.length} bytes)`);
  }

  // built output + dossier consistency, recomputed from out/ itself
  for (const rel of ['game/index.html', 'DOSSIER.md', 'dossier.json']) {
    ok(existsSync(join(OUT, rel)), `out/${rel} exists`);
  }
  if (existsSync(join(OUT, 'dossier.json'))) {
    const onDisk = readFileSync(join(OUT, 'dossier.json'));
    let rebuilt: Uint8Array | null = null;
    try {
      rebuilt = buildDossier(OUT, CAPS);
    } catch (err) {
      ok(false, `buildDossier(out) succeeds (${(err as Error).message})`);
    }
    if (rebuilt) {
      ok(Buffer.from(rebuilt).equals(onDisk),
        'out/dossier.json equals buildDossier(out) byte for byte');
      const doc = JSON.parse(onDisk.toString('utf8')) as {
        schema?: string; cover?: number; text?: string;
        images?: { name: string; media_type: string }[];
      };
      ok(doc.schema === 'makefun/dossier/v1', 'dossier schema is makefun/dossier/v1');
      ok(doc.cover === 0, 'dossier cover is the first screenshot');
      ok(Array.isArray(doc.images) && doc.images.length === shots.length,
        `dossier embeds all ${shots.length} screenshots`);
      ok(typeof doc.text === 'string' && doc.text.includes('## Game')
        && doc.text.includes('game/index.html'),
        'dossier text carries the Game block and the game source');
      ok(typeof doc.text === 'string'
        && Buffer.byteLength(doc.text, 'utf8') <= CAPS.text_max_bytes,
        'dossier text within text_max_bytes');
    }
  }

  if (problems.length) {
    console.error(`\n--check FAILED: ${problems.length} problem(s)`);
    return 1;
  }
  console.log('\n--check passed: game, screenshots and dossier are consistent.');
  return 0;
}

const args = process.argv.slice(2);
try {
  build();
  if (args.includes('--check')) process.exit(check());
} catch (err) {
  console.error(`error: ${(err as Error).message}`);
  process.exit(1);
}
