#!/usr/bin/env node
// Build the itch.io edition of MNKISWAN Meadow: a ZIP to upload as an HTML game ("This file will be played in the
// browser").
//
//   node tools/build-itch.mjs              -> dist-itch/ and dist-itch.zip
//   OUT=/tmp/x ZIP=/tmp/x.zip node tools/build-itch.mjs
//
// It is the GitHub Pages edition (tools/build-pages.mjs: the farm runs inside the page, saved in the browser) with
// the three changes itch.io needs:
//   1. relative paths. itch.io serves every upload from a new folder on its CDN (html-classic.itch.zone/html/<id>/),
//      so nothing may start with '/' or name a fixed host: the page works out its own folder when it starts and points
//      the asset base (<meta name="hh-assets">) and the pack index there
//   2. at most 1000 files (itch.io's limit for a web game). The ~470 JavaScript modules become ONE bundle (esbuild,
//      game.js); the models and sounds ship only as their packs (<meta name="hh-packs-only">, net/packs.js), not also
//      as single files; the icons only at 128 px (<meta name="hh-icons-one-size">, render/icons.js); no .wav fallbacks
//      and no landing page
//   3. no service worker, no web-app manifest, no fall-back watchdog (there is no server to fall back to)
//
// esbuild: `npm i -D esbuild` (or ESBUILD=/path/to/esbuild). The zip: the `zip` command (Linux / macOS), else
// PowerShell's Compress-Archive on Windows.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(ROOT, process.env.OUT || 'dist-itch');
const ZIP = path.resolve(ROOT, process.env.ZIP || `${path.basename(OUT)}.zip`);
const STAGE = `${OUT}.stage`;
const PLACEHOLDER = 'https://itch-base.invalid/hh';
const LIMIT = 1000;

// 1. the Pages edition, built against a placeholder base that step 3 makes relative
fs.rmSync(STAGE, { recursive: true, force: true });
execFileSync(process.execPath, [path.join(ROOT, 'tools/build-pages.mjs')], {
  cwd: ROOT, stdio: 'inherit', env: { ...process.env, BASE: PLACEHOLDER, OUT: STAGE },
});

// 2. every module in one bundle (dynamic import()s are inlined: they all name fixed relative files)
const esbuildBin = process.env.ESBUILD || null;
const bundleArgs = {
  entryPoints: [path.join(ROOT, 'public/js/local/boot.js')],
  bundle: true, format: 'esm', target: 'es2022', minify: true, legalComments: 'none', logLevel: 'error',
  outfile: path.join(OUT, 'game.js'),
  alias: {
    'node:crypto': path.join(ROOT, 'public/js/local/shim-crypto.js'),
    'node:perf_hooks': path.join(ROOT, 'public/js/local/shim-perf-hooks.js'),
    three: path.join(ROOT, 'node_modules/three/build/three.module.js'),
    'three/addons': path.join(ROOT, 'node_modules/three/examples/jsm'),
  },
};
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
if (esbuildBin) {
  const a = bundleArgs;
  execFileSync(esbuildBin, [...a.entryPoints, '--bundle', `--format=${a.format}`, `--target=${a.target}`, '--minify',
    '--legal-comments=none', `--log-level=${a.logLevel}`, `--outfile=${a.outfile}`,
    ...Object.entries(a.alias).map(([k, v]) => `--alias:${k}=${v}`)], { cwd: ROOT, stdio: 'inherit' });
} else {
  let esbuild;
  try { esbuild = await import('esbuild'); } catch {
    throw new Error('esbuild is missing: run `npm i -D esbuild` (or set ESBUILD=/path/to/esbuild)');
  }
  await esbuild.build(bundleArgs);
}

// 3. the files the bundle does not replace: public/ without its modules, the landing page, the .wav fallbacks, the
//    64 px icons, the web-app bits and every model / sound that is in a pack
const pub = path.join(STAGE, 'public');
const packs = JSON.parse(fs.readFileSync(path.join(pub, 'assets/packs/index.json'), 'utf8'));
const inPack = new Set();
for (const p of Object.values(packs)) for (const name of Object.keys(p.files)) inPack.add(`${p.dir}${name}`);
const skip = (rel) => rel.startsWith('/js/') || rel.startsWith('/assets/landing/') || rel.startsWith('/assets/icons/64/')
  || rel.startsWith('/assets/pwa/') || /^\/(landing|harness-callback|pages)\.html$/.test(rel)
  || /^\/manifest(\.[a-z]+)?\.webmanifest$/.test(rel) || /^\/css\/landing\.css$/.test(rel)
  || (rel.startsWith('/assets/audio/') && rel.endsWith('.wav')) || inPack.has(rel) || rel.endsWith('/.DS_Store');
let copied = 0;
(function copy(dir, rel) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    const a = path.join(dir, e.name);
    if (e.isDirectory()) { copy(a, r); continue; }
    if (skip(r)) continue;
    const to = path.join(OUT, 'public', r);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(a, to);
    copied++;
  }
})(pub, '');

// 4. the page: no import map, module preloads, integrity list, watchdog or manifest; game.js as its one module; the
//    asset base and the pack index worked out from the page's own address when it starts
let html = fs.readFileSync(path.join(STAGE, 'index.html'), 'utf8');
const esc = PLACEHOLDER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
html = html
  .replace(/<script type="importmap">[\s\S]*?<\/script>\s*/g, '')
  .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
  .replace(/<script type="application\/json" id="hh-sri">[\s\S]*?<\/script>\s*/g, '')
  .replace(/<link rel="manifest"[^>]*>\s*/g, '')
  .replace(/<link rel="preconnect"[^>]*>\s*/g, '')
  .replace(/<meta name="referrer"[^>]*>\s*/g, '')
  .replace(/\s(integrity="[^"]*"|crossorigin="anonymous")/g, '')
  .replace(/<script\b[^>]*type="module"[^>]*src="[^"]*boot\.js[^"]*"[^>]*><\/script>/, '<script type="module" src="./game.js"></script>');
if (!html.includes('src="./game.js"')) throw new Error('index.html: the module entry was not replaced');
// the base, absolute from the page's own folder (fetch, workers and new URL() all take it), before any module runs
const baseScript = '<script>(function(){var b=new URL(".",location.href).href.replace(/\\/$/,"");'
  + 'var s=document.querySelector(\'meta[name="hh-assets"]\');if(s)s.content=b+"/public";'
  + 'var p=document.querySelector(\'meta[name="hh-packs"]\');if(p)p.content=b+"/public/assets/packs/index.json";})();</script>';
html = html.replace(/(<meta name="hh-packs"[^>]*>)/, `$1\n  <meta name="hh-packs-only" content="1">\n  <meta name="hh-icons-one-size" content="1">\n  ${baseScript}`);
html = html.replace(new RegExp(`${esc}/public/`, 'g'), './public/').replace(new RegExp(`${esc}/`, 'g'), './');
if (html.includes(PLACEHOLDER)) throw new Error('index.html still names the placeholder base');
if (/\b(href|src)="\/(?!\/)/.test(html)) throw new Error('index.html still has a root path');
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.rmSync(STAGE, { recursive: true, force: true });

// 5. count, size and zip
let files = 0;
let bytes = 0;
let biggest = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const a = path.join(d, e.name);
    if (e.isDirectory()) walk(a);
    else { files++; const n = fs.statSync(a).size; bytes += n; biggest = Math.max(biggest, n); }
  }
})(OUT);
if (files > LIMIT) throw new Error(`${files} files: itch.io allows ${LIMIT} for a web game`);
fs.rmSync(ZIP, { force: true });
if (process.platform === 'win32') {
  execFileSync('powershell', ['-NoProfile', '-Command', `Compress-Archive -Path '${OUT}\\*' -DestinationPath '${ZIP}'`], { stdio: 'inherit' });
} else {
  execFileSync('zip', ['-qr9', ZIP, '.'], { cwd: OUT, stdio: 'inherit' });
}
const zipMb = (fs.statSync(ZIP).size / 1048576).toFixed(1);
console.log(`built ${OUT}: ${files} files (itch.io allows ${LIMIT}), ${(bytes / 1048576).toFixed(1)} MB (500 MB allowed), `
  + `largest file ${(biggest / 1048576).toFixed(1)} MB (200 MB allowed), ${copied} of them from public/; ${ZIP}: ${zipMb} MB`);
