#!/usr/bin/env node
// The storybook cast (shared/content/cast.js): public/assets/cast/<body>.glb as delivered (~47k triangles, 80 joints,
// ~2 MB, uncompressed) -> two meshopt-compressed cuts the game loads (render/cast-skin.js):
//   <body>.glb       the full mesh, quantised + EXT_meshopt_compression (~2 MB -> ~0.7 MB)
//   <body>-lite.glb  ~LITE_TRIS triangles, textures at half size, for phones and the Low tier (~0.2 MB)
// Dev-only; the outputs are committed. Sources: assets-src/cast/<body>.glb (gitignored). On the first run the
// delivered files are copied there; they are also in git history before this tool existed.
//
//   HH_ASSET_TOOLS=~/.cache/hh-asset-tools/node_modules node tools/build-cast.mjs [--only <body>]
// (the same tool folder as tools/build-assets.mjs, plus sharp: npm i --no-save --prefix ~/.cache/hh-asset-tools sharp)
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MEADOW_CAST } from '../shared/content/cast.js';
import { ROOT, tools } from './build-assets.mjs';

const LITE_TRIS = 9000;
const SRC = path.join(ROOT, 'assets-src', 'cast');
const OUT = path.join(ROOT, 'public', 'assets', 'cast');
const argv = process.argv.slice(2);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;

const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);

const t = await tools();
const { fns } = t;
const toolDir = process.env.HH_ASSET_TOOLS || path.join(process.env.HOME || '', '.cache', 'hh-asset-tools', 'node_modules');
const sharp = (await import(pathToFileURL(createRequire(path.join(toolDir, 'noop.js')).resolve('sharp')).href)).default;
/** The lite cut's texture size: the 1024 colour map at 512, the 512 normal and roughness maps at 256. */
const LITE_TEX = 512;
fs.mkdirSync(SRC, { recursive: true });
for (const body of Object.keys(MEADOW_CAST)) {
  if (only && body !== only) continue;
  const src = path.join(SRC, `${body}.glb`);
  const out = path.join(OUT, `${body}.glb`);
  if (!fs.existsSync(src)) {
    const delivered = await t.io.read(out);
    if (delivered.getRoot().listExtensionsUsed().some((e) => e.extensionName === 'EXT_meshopt_compression')) {
      throw new Error(`${body}: no source in ${SRC} and ${out} is already built (restore it from git history)`);
    }
    fs.copyFileSync(out, src);
  }
  const before = fs.statSync(src).size;
  const pack = (doc) => doc.transform(fns.prune(), fns.dedup(),
    fns.quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }),
    fns.meshopt({ encoder: t.enc, level: 'high' }));

  const full = await t.io.read(src);
  const tris = triangles(full);
  await pack(full);
  await t.io.write(out, full);

  const lite = await t.io.read(src);
  await lite.transform(fns.weld(),
    fns.simplify({ simplifier: t.simp, ratio: Math.min(1, LITE_TRIS / tris), error: 0.02, lockBorder: false }),
    fns.textureCompress({ encoder: sharp, resize: [LITE_TEX, LITE_TEX], slots: /baseColor/, quality: 82 }),
    fns.textureCompress({ encoder: sharp, resize: [LITE_TEX / 2, LITE_TEX / 2], slots: /^(?!baseColor)/, quality: 82 }));
  const liteTris = triangles(lite);
  await pack(lite);
  const liteOut = path.join(OUT, `${body}-lite.glb`);
  await t.io.write(liteOut, lite);
  const kb = (f) => `${Math.round(fs.statSync(f).size / 1024)} KB`;
  console.log(`${body}: ${Math.round(before / 1024)} KB, ${tris} tris -> full ${kb(out)}; lite ${kb(liteOut)}, ${liteTris} tris`);
}
