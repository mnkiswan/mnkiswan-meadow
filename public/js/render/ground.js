Warning: truncated output (original token count: 30873)
Total output lines: 2194

// Terrain, the painted ground, land ownership, water and the build grid (tech §10.2, visual-ux-juice §3.5,
// §4.7, §4.9; GDD §2.1-2.4, §8.1). Owned by the render-world lane.
//
// One terrain mesh (flat farm, gentle hills in the decorative ring, a river along the south edge widening
// into a lake past the south-east corner) drawn with ONE Lambert material whose fragment shader paints the
// ground: two-tone lawn with colour noise, mowing stripes and blade detail on owned land; desaturated, hazy
// wild meadow on land for sale; darker forest floor on the hills; sand banks; worn dirt paths from the
// ground-layer path objects; a soft footprint AO under every placed object; drifting cloud shadows; season
// and rain tints; and, in build mode, the tile grid. No extra draw calls for any of that: it all comes from
// two small data textures. The drag-paint highlight floats above the soil as one instanced draw.
//
//   heightAt(x, z) -> metres            terrain height (pure; 0 on the farm)
//   landTiles(expansionIds, liveIds?, extraRects?) -> Uint8Array(64*64)   0 outside the farm, 1 owned, 2 for sale (a
//                                       live expansion not owned), 3 later land (pure); extraRects = land a restoration
//                                       gave the farm (the Hollow Meadow), owned
//   PLACES / TRACKS / padMask(x, z) / laneZ(x)   the world places' layout and flat pads (wave 2)
//   boundaryEdges(tiles) -> [[x0, z0, x1, z1]]               tile edges between owned and other land (pure)
//   saleSigns(expansionIds) -> [{ id, x, z, rot }]          one signpost per live, unowned expansion (pure)
//   liveUnionDist(x, z) -> metres     distance from a point to the land the farm owns or can buy (every live
//                                       expansion rect), 0 inside it (pure; the forest edge, scene.js)
//   wildOnSale(land, signs) -> [{ key, x, z, yaw, s, exp }]   the overgrowth on live land for sale (pure, tested)
//   cheapShadows(shader)                a 2-tap hardware-PCF shadow lookup instead of three's 5-tap Vogel disk
//                                       (onBeforeCompile helper for the ground, tufts and soil: performance-04); 4 taps
//                                       when SHADOW_KERNEL.taps is 4 (QA r3 R3-02), 8 past SHADOW_KERNEL.wideAbove texels of
//                                       radius (QA r4 R4-01); shadowKernelKey() its program key
//   addOcclusionFade(material, groundMap) scenery that stands between the camera and the OWNED farm dithers
//                                       away (the forest wall never hides a plot)
//   createGround(layers, { scenery, quality }) -> ground
//     ground.setState(state) / ground.sync(ids, topics, state) / ground.setFx(fx) (the "clear the forest" moment)
//     ground.grid(visible) / ground.gridFocus(x, z | null) / ground.highlight(tiles, style) / ground.update(dt)
//     ground.setHaze(linearRgb) / ground.setQuality(q) / ground.expansionAt(x, z) -> id | null
//     ground.ownedAt(x, z) -> boolean / ground.bounds() -> { x0, z0, x1, z1 } owned land in tiles
//     ground.setBlobShadows(sunDir [x, y, z] | null)   mobile wave: a device without a shadow map paints a soft blob
//                                       shadow beside every tall object into the footprint AO, cast away from the sun
//                                       (the direction is snapped to 10 deg; null removes them)
//   blobShadow(o, w, d, height, sunDir) -> { cx, cz, ux, uz, la, lb, k } | null   one blob in metres (pure, tested)
import * as THREE from 'three';
import { CONTENT, defOf, isLive } from '../../../shared/content/index.js';
import { TILE_M, WORLD_TILES, FARM_MIN, FARM_MAX } from '../../../shared/content/config.js';
import { footprint } from '../../../shared/rules/grid.js';
import * as grid from '../../../shared/rules/grid.js';
import { models, addShaderPatch, LOOK, LAMPS_PARS, LAMPS_FRAG } from './models.js';
import { WORLD, addSway, addFoliageTint } from './world-uniforms.js';
import { gradeUniforms } from './renderer.js';
import { rewardLandRects, liveNow, isLandRow, ownedLand } from './world-state.js';

export const WATER_Y = -0.45;
const W = WORLD_TILES * TILE_M;                 // 128 m
const N = WORLD_TILES;

// ---------------------------------------------------------------------------------------------------
// Deterministic noise (no Math.random: both screens and every reload draw the same world)
function hash2(ix, iz) {
  // murmur3 fmix32 over a linear combination: neighbouring keys decorrelate fully
  let h = (Math.imul(ix | 0, 0x27d4eb2d) + Math.imul(iz | 0, 0x165667b1) + 0x9e3779b9) | 0;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t) => t * t * (3 - 2 * t);
/** Value noise in [0, 1). */
export function noise2(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = fade(x - ix);
  const fz = fade(z - iz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}
export function fbm(x, z, oct = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f + i * 17.3, z * f - i * 9.1); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
const smoothstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** River centre line (z, metres) at x: along the south edge, past the farm's last row. It swings south below
 *  the greenhouse (x ~ 30) so Grandma's glasshouse has flat ground between the lane and the bank. */
export const riverZ = (x) => 138 + 4.5 * Math.sin(x * 0.024 + 1.3) + 2 * Math.sin(x * 0.061) + 3.5 * Math.exp(-(((x - 30) / 15) ** 2));
export const riverHalf = (x) => 7.5 + 1.6 * Math.sin(x * 0.043 + 0.7);
export const LAKE = Object.freeze({ x: 176, z: 168, r: 30 });
export const ROAD_Z = 120;                       // the country lane between the farm and the river
export const BRIDGE_X = 64;
/** The lane's centre line (z, metres) at x: it wanders a little (the painted lane and everything that avoids it). */
export const laneZ = (x) => ROAD_Z + 1.2 * Math.sin(x * 0.05);

/**
 * The M1b world places around the farm (GDD §2.2, §5.6-5.9), in metres. Each sits on a flat pad (`heightAt`
 * flattens it, the forest keeps off it, the ground shader paints it): the County Fair grounds beyond the lower-left
 * by the lane (Fairground Lane, expansion 6, leads there), Captain Reed's barge jetty on the river below the
 * Riverbank (expansion 7), Grandma's old greenhouse by the river and the old water mill on the far bank (its wheel
 * turns in full view of the farm), the Hollow Meadow beyond
 * the north-west edge (Restoration 3's land) and the Hollow Village across the river. `pad` = [cx, cz, hx, hz, r].
 */
export const PLACES = Object.freeze({
  fair: Object.freeze({ x: -13, z: 106, pad: [-13, 106, 17, 13, 7] }),
  jetty: Object.freeze({ x: 46, z: 127.5, pad: [46, 126, 6, 4, 3] }),
  greenhouse: Object.freeze({ x: 29, z: 128.5, pad: [29, 128.5, 9, 6, 3] }),
  mill: Object.freeze({ x: 100, z: 145.4, pad: [100, 147.5, 6, 3.4, 3] }),
  meadow: Object.freeze({ x: 8, z: 32, pad: [8, 32, 9, 17, 4] }),
  village: Object.freeze({ x: 70, z: 172, pad: [70, 172, 58, 25, 10] }),
  // wave 3 (M2): the Stable Paddock's riding track and horse-show ring west of the farm (GDD §3.9 #11), the Walnut
  // Grove's picnic clearing east of it (#12), and the Orchard Pond's windpump in the north-east corner (Restoration 4)
  paddock: Object.freeze({ x: -1, z: 83, pad: [-1, 83, 13, 11.5, 4] }),
  picnic: Object.freeze({ x: 121, z: 80, pad: [121, 80, 6.5, 8, 3] }),
  orchard: Object.freeze({ x: 121.5, z: 10, pad: [121.5, 10, 9.5, 7, 3] }),
});
/** Dirt tracks from the lane to the places: [x0, z0, x1, z1] (metres), painted ~2.4 m wide. */
export const TRACKS = Object.freeze([
  [46, 121, 46, 131.5], [29, 121.5, 29, 124.6], [100, 148.5, 100, 158.5], [-13, 120.5, -13, 112],
  // the Hollow Village's river road, both sides of the main street
  [14, 159.5, 64, 157.5], [64, 157.5, 128, 159.5],
]);
/** Wave 3 (M2) tracks that appear with their expansion or project: [x0, z0, x1, z1, owner] (owner = expansion id or
 *  'restore:<id>'): the path up the Sunset Hill, through the picnic clearing, round the Willow Pond and to the
 *  Orchard Pond's windpump. Painted like TRACKS, only while their owner is the farm's. */
export const FEATURE_TRACKS = Object.freeze([
  Object.freeze([104, 13, 99, 2, 'sunset_hill']), Object.freeze([99, 2, 96, -6, 'sunset_hill']),
  Object.freeze([113, 84.5, 119, 83.5, 'walnut_grove']), Object.freeze([15.5, 57, 13.6, 51.5, 'willow_pond']),
  Object.freeze([114, 14, 121, 11, 'restore:orchard_pond']),
]);

/** The ground shader's pads, in uniform order: the five M1b places, then the M2 pads that show once owned. */
export const PAD_KEYS = Object.freeze(['fair', 'jetty', 'greenhouse', 'mill', 'village', 'paddock', 'picnic', 'orchard']);
/** Shader-only mown pads (no flattening): the Olive Terrace's bands and Sunset Hill's crest, once owned. */
export const MOWN_PADS = Object.freeze({ terrace: Object.freeze([32, -5.5, 18.5, 13.4, 2]), summit: Object.freeze([97, -7, 6.5, 6.5, 6]) });
/** Who owns each M2 pad (an expansion id or 'restore:<id>'). */
export const PAD_OWNER = Object.freeze({ paddock: 'stable_paddock', picnic: 'walnut_grove', orchard: 'restore:orchard_pond', terrace: 'olive_terrace',
  summit: 'sunset_hill' });
/** The Stable Paddock's oval riding track (centre line, metres) round the horse-show ring, on the paddock pad. */
export const RIDING = Object.freeze({ x: -1, z: 83, rx: 10.2, rz: 8.6 });

/** The Willow Pond (GDD §3.9 #9, "a large pond with dock, lily pads"): an oval carved into the ring beside the
 *  parcel's west edge, south of the Hollow Meadow (the farm board stays flat, GDD §2.4). Metres. */
export const POND = Object.freeze({ x: 7, z: 58.8, rx: 6.3, rz: 7.2 });
/** The Willow Pond's fishing dock (GDD §6.2 #21): it leaves the farm through a gap in the fence on the west edge of
 *  tile (tx, tz) and runs `len` m west over the water; the fishing spot is that edge tile. */
export const POND_DOCK = Object.freeze({ tx: 8, tz: 28, x: 16, z: 57, len: 6.4 });
/** The Orchard Pond (Restoration 4): a round pond on its pad in the north-east corner, fed by a windpump. */
export const ORCHARD_POND = Object.freeze({ x: 127.5, z: 9.5, rx: 4.3, rz: 3.5 });
/** The Olive Terrace (GDD §3.9 #13, "terraced slope, stone steps"): `n` flat bands climbing the hill north of the
 *  parcel, each `rise` m above the last, `step` m deep, with a dry-stone riser at each band's south edge. */
export const TERRACES = Object.freeze({ x0: 14, x1: 50, z1: 7.5, step: 6.5, rise: 1.3, n: 4, feather: 7, riser: 0.1 });
/** Sunset Hill's summit (GDD §2.4 "the hilltop of Sunset Hill", §3.9 #15): a round grassy crest behind the parcel,
 *  flat on top for the lone tree and the bench. */
export const SUMMIT = Object.freeze({ x: 97, z: -7, r: 17, h: 8.5, top: 4 });

/** Where the terraces' risers are (z of each wall's middle, south to north), metres (pure). */
export function terraceRisers() {
  const T = TERRACES;
  return Array.from({ length: T.n }, (_, i) => T.z1 - (i + T.riser * 0.5) * T.step);
}

/** The terrace height at (x, z) given the natural hill height h (pure; h unchanged outside the terraces). */
function terraceAt(h, x, z) {
  const T = TERRACES;
  const u = (T.z1 - z) / T.step;                 // 0 at the first riser, n at the top band's north edge
  if (u < -0.2 || u > T.n + 2 || x < T.x0 - T.feather || x > T.x1 + T.feather) return h;
  const mx = smoothstep(T.x0 - T.feather, T.x0, x) * smoothstep(T.x1 + T.feather, T.x1, x);
  const top = T.n * T.rise;
  let lev;
  if (u <= 0) lev = 0;
  else if (u < T.n) { const i = Math.floor(u); lev = (i + smoothstep(0, T.riser, u - i)) * T.rise; } else lev = top;
  // above the top band the terrace hands back to the hill (never below the top band: no ditch)
  if (u > T.n) lev = Math.max(top, top + (h - top) * smoothstep(T.n, T.n + 1.6, u));
  return h + (lev - h) * mx;
}

/** Ellipse distance (1 on the rim) of (x, z) from a pond. */
const pondE = (P, x, z) => Math.hypot((x - P.x) / P.rx, (z - P.z) / P.rz);
/** Carve a pond into the height h: a soft basin, the bank sloping in from 1.32 of the radius (pure). */
function pondAt(h, P, x, z) {
  const e = pondE(P, x, z);
  if (e > 1.4) return h;
  return h * smoothstep(0.85, 1.35, e) - 1.7 * smoothstep(1.18, 0.5, e);
}

/** Signed distance (metres) from a point to a rounded rectangle pad [cx, cz, hx, hz, r] (negative inside). */
export function padDist(x, z, p) {
  // F6a (perf-a11y#15): index access, not parameter destructuring (249 ms of a phone's boot in the per-vertex loops),
  // and a square root only outside the rounded rectangle
  const r = p[4];
  const qx = Math.abs(x - p[0]) - p[2] + r;
  const qz = Math.abs(z - p[1]) - p[3] + r;
  const ox = qx > 0 ? qx : 0; const oz = qz > 0 ? qz : 0;
  return (ox || oz ? Math.sqrt(ox * ox + oz * oz) : 0) + Math.min(qx > qz ? qx : qz, 0) - r;
}

/** 1 on a place's flat pad, easing to 0 over `feather` metres outside it (pure). */
export function padMask(x, z, feather = 9) {
  let m = 0;
  for (const p of Object.values(PLACES)) {
    const d = padDist(x, z, p.pad);
    if (d < feather) m = Math.max(m, d <= 0 ? 1 : smoothstep(feather, 0, d));
  }
  return m;
}

/** Terrain height in metres. 0 on the farm and its margin; hills, river and lake outside. Pure. */
export function heightAt(x, z) {
  const m = 10;                                  // flat margin around the farmable square
  const x0 = FARM_MIN * TILE_M - m;
  const x1 = FARM_MAX * TILE_M + m;
  const dx = Math.max(x0 - x, 0, x - x1);
  const dzN = Math.max(x0 - z, 0);
  const dzS = Math.max(z - x1, 0);
  // Hills rise in the west, north and east; the south stays low for the lane, the river and the village.
  const out = Math.hypot(dx, dzN);
  const south = smoothstep(0, 20, dzS);
  // the bank rises right behind the forest edge: depth in every direction (visual-01)
  const hillMask = smoothstep(0, 40, out) * (1 - south * smoothstep(20, 0, dx)) + smoothstep(70, 140, dzS) * 0.8;
  const hills = (0.35 + 0.65 * fbm(x * 0.011, z * 0.011)) * 26 * hillMask;
  const bumps = (fbm(x * 0.06, z * 0.06, 2) - 0.5) * 1.2 * smoothstep(2, 20, Math.max(out, dzS));
  // the world places stand on flat ground (the river and the lake are carved after this)
  let h = (hills + bumps) * (1 - padMask(x, z));
  // wave 3 (M2): the Olive Terrace's bands, Sunset Hill's crest, the Willow Pond and the Orchard Pond
  if (z < 10) {
    h = terraceAt(h, x, z);
    const ds = Math.hypot(x - SUMMIT.x, z - SUMMIT.z);
    if (ds < SUMMIT.r) h = Math.max(h, SUMMIT.h * (1 - smoothstep(SUMMIT.top, SUMMIT.r, ds)) - 0.25 * (fbm(x * 0.2, z * 0.2, 2) - 0.5) * smoothstep(SUMMIT.top, SUMMIT.r, ds));
  }
  if (x > 118 && z < 16) h = pondAt(h, ORCHARD_POND, x, z);
  else if (x < 18 && z > 44 && z < 74) h = pondAt(h, POND, x, z);
  // River: a soft channel with sloping banks.
  const rz = riverZ(x);
  const hw = riverHalf(x);
  const dr = Math.abs(z - rz);
  if (dr < hw + 7) h = h * smoothstep(hw - 1, hw + 7, dr) + -2.3 * smoothstep(hw + 5, hw - 2, dr);
  // Lake past the south-east corner.
  const dl = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.25) - (LAKE.r + 5 * (noise2(x * 0.05, z * 0.05) - 0.5));
  if (dl < 8) h = Math.min(h, h * smoothstep(-1, 8, dl) + -2.6 * smoothstep(6, -3, dl));
  return h;
}

// ---------------------------------------------------------------------------------------------------
// Land ownership (pure)
function fill(tiles, rects, v, only = null) {
  for (const [x, z, w, d] of rects) {
    for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      if (only === null || tiles[j * N + i] === only) tiles[j * N + i] = v;
    }
  }
}

/** Per tile: 0 outside the farmable square, 1 owned, 2 for sale (live, not owned), 3 later land. */
export function landTiles(expansionIds, live = (e) => liveNow(e), extraRects = []) {
  const t = new Uint8Array(N * N);
  fill(t, [[FARM_MIN, FARM_MIN, FARM_MAX - FARM_MIN, FARM_MAX - FARM_MIN]], 3);
  const owned = new Set(expansionIds);
  // (wave 5: a retired small parcel is never for sale itself: its land is sold as part of a big row)
  for (const e of CONTENT.expansions.values()) if (!owned.has(e.id) && e.retired !== true && live(e)) fill(t, e.rects, 2);
  for (const id of owned) { const e = CONTENT.expansions.get(id); if (e) fill(t, e.rects, 1); }
  if (extraRects && extraRects.length) fill(t, extraRects, 1);
  return t;
}

/** Tile edges where owned land meets anything else: [x0, z0, x1, z1] in tile units (axis-aligned, length 1). */
export function boundaryEdges(tiles) {
  const own = (x, z) => x >= 0 && z >= 0 && x < N && z < N && tiles[z * N + x] === 1;
  const out = [];
  for (let z = 0; z < N; z++) {
    for (let x = 0; x < N; x++) {
      if (!own(x, z)) continue;
      if (!own(x, z - 1)) out.push([x, z, x + 1, z]);
      if (!own(x, z + 1)) out.push([x, z + 1, x + 1, z + 1]);
      if (!own(x - 1, z)) out.push([x, z, x, z + 1]);
      if (!own(x + 1, z)) out.push([x + 1, z, x + 1, z + 1]);
    }
  }
  return out;
}

/**
 * One "For sale" signpost per live, unowned expansion, on its tile nearest the owned land's centre, facing it.
 * Returns tiles (float centre) and a rotation in quarter turns. Wave 5 ("fewer, bigger expansions"): land is sold by
 * the big parcel, so the pieces of one parcel (rows with the same `parcel`) share ONE sign (`id` = the piece it stands
 * on, `parcel` = the parcel), and a retired small row never gets one.
 */
export function saleSigns(expansionIds) {
  const owned = new Set(expansionIds);
  let cx = 0;
  let cz = 0;
  let n = 0;
  for (const id of owned) {
    const e = CONTENT.expansions.get(id);
    if (!e) continue;
    for (const [x, z, w, d] of e.rects) { cx += (x + w / 2) * w * d; cz += (z + d / 2) * w * d; n += w * d; }
  }
  if (!n) return [];
  cx /= n; cz /= n;
  const out = [];
  const ownedAll = ownedLand(expansionIds);
  const groups = new Map();
  for (const e of CONTENT.expansions.values()) {
    // wave 5: never a retired small parcel's sign, nor one for land that is already the farm's; a parcel's pieces group
    if (owned.has(e.id) || !isLandRow(e) || ownedAll.has(e.id)) continue;
    const g = typeof e.parcel === 'string' ? `p:${e.parcel}` : e.id;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(e);
  }
  for (const rows of groups.values()) {
    let best = null;
    for (const e of rows) {
      for (const [x, z, w, d] of e.rects) {
        // the tile of the rect closest to the owned centre, kept one tile inside the rect
        const tx = Math.min(x + w - 2, Math.max(x + 1, Math.floor(cx)));
        const tz = Math.min(z + d - 2, Math.max(z + 1, Math.floor(cz)));
        const dd = (tx + 0.5 - cx) ** 2 + (tz + 0.5 - cz) ** 2;
        if (!best || dd < best.dd) best = { x: tx + 0.5, z: tz + 0.5, dd, id: e.id };
      }
    }
    if (!best) continue;
    const ang = Math.atan2(cx - best.x, cz - best.z);                 // face the farm
    out.push({ id: best.id, parcel: typeof rows[0].parcel === 'string' ? rows[0].parcel : null, x: best.x, z: best.z,
      rot: ((Math.round(ang / (Math.PI / 2)) % 4) + 4) % 4, yaw: ang });
  }
  return out;
}

/**
 * Wave 5 ("fewer, bigger expansions"): the corners of every parcel for sale, where a survey stake stands, so the owners
 * see how far one parcel reaches. A parcel is the rows sharing a `parcel` (else a row alone); its outline is the union
 * of their tiles; a corner is a tile vertex where 1 or 3 of the 4 tiles round it are the parcel's. Pure:
 * [{ x, z, group }] in tiles (vertices).
 */
export function parcelCorners(expansionIds) {
  const owned = new Set(expansionIds);
  const ownedAll = ownedLand(expansionIds);
  const groups = new Map();
  for (const e of CONTENT.expansions.values()) {
    if (owned.has(e.id) || !isLandRow(e) || ownedAll.has(e.id)) continue;
    const g = typeof e.parcel === 'string' ? `p:${e.parcel}` : e.id;
    if (!groups.has(g)) groups.set(g, new Set());
    for (const [x, z, w, d] of e.rects) for (let j = z; j < z + d; j++) for (let i = x; i < x + w; i++) groups.get(g).add(j * N + i);
  }
  const out = [];
  for (const [g, tiles] of groups) {
    const inG = (i, j) => i >= 0 && j >= 0 && i < N && j < N && tiles.has(j * N + i);
    const seen = new Set();
    for (const t of tiles) {
      const ti = t % N; const tj = Math.floor(t / N);
      for (const [vi, vj] of [[ti, tj], [ti + 1, tj], [ti, tj + 1], [ti + 1, tj + 1]]) {
        const k = vj * (N + 1) + vi;
        if (seen.has(k)) continue;
        seen.add(k);
        const n = (inG(vi - 1, vj - 1) ? 1 : 0) + (inG(vi, vj - 1) ? 1 : 0) + (inG(vi - 1, vj) ? 1 : 0) + (inG(vi, vj) ? 1 : 0);
        // a diagonal pair (2 tiles touching only at this vertex) is a corner too
        const diag = n === 2 && inG(vi - 1, vj - 1) === inG(vi, vj);
        if (n === 1 || n === 3 || diag) out.push({ x: vi, z: vj, group: g });
      }
    }
  }
  return out;
}

/** A survey stake (wave 5): a pale peg with an orange ribbon tied on, the tail swaying. */
function stakeGeometry() {
  const ribbon = {
    pos: [0.05, 0.62, 0.03, 0.42, 0.5, 0.05, 0.05, 0.5, 0.03, 0.05, 0.62, -0.03, 0.4, 0.46, -0.05, 0.05, 0.5, -0.03],
    nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], idx: [0, 1, 2, 3, 5, 4],
    colAt: () => lin('#FF7A1F'), swayAt: (i) => (i === 1 || i === 4 ? 1.4 : 0),
  };
  return partsGeometry([boxPart(0.09, 0.8, 0.09, 0, 0.4, 0, '#E8D3A8', 0.95), boxPart(0.13, 0.06, 0.13, 0, 0.56, 0, '#FF7A1F'), ribbon]);
}

/** Live expansion rects (owned or for sale) in metres [x0, z0, x1, z1]. */
export function liveRects(live = (e) => liveNow(e)) {
  const out = [];
  for (const e of CONTENT.expansions.values()) {
    if (!live(e) || e.retired === true) continue;
    for (const [x, z, w, d] of e.rects) out.push([x * TILE_M, z * TILE_M, (x + w) * TILE_M, (z + d) * TILE_M]);
  }
  return out;
}

/** Distance (metres) from a point to the union of rects (0 inside one). Pure. */
export function liveUnionDist(x, z, rects) {
  let best = Infinity;
  for (const [x0, z0, x1, z1] of rects) {
    const dx = Math.max(x0 - x, 0, x - x1);
    const dz = Math.max(z0 - z, 0, z - z1);
    best = Math.min(best, Math.hypot(dx, dz));
    if (best === 0) return 0;
  }
  return best;
}

/**
 * The overgrowth on live land for sale (visual-01: FV2's "clear the forest"): trees and bushes at ~0.6 of the
 * forest's density, 2 tiles clear of the owned land and of the signposts, gone when the parcel is bought.
 * Pure: [{ key, x, z, yaw, s, exp }] in metres; `exp` is the expansion the item stands on.
 */
export function wildOnSale(land, signs, expansionOf) {
  const out = [];
  const CELL = 4.2;
  for (let gz = FARM_MIN * TILE_M; gz < FARM_MAX * TILE_M; gz += CELL) {
    for (let gx = FARM_MIN * TILE_M; gx < FARM_MAX * TILE_M; gx += CELL) {
      const i = Math.round(gx * 13 + gz * 197);
      const x = gx + CELL / 2 + (hash2(i, 711) - 0.5) * CELL * 0.85;
      const z = gz + CELL / 2 + (hash2(i, 712) - 0.5) * CELL * 0.85;
      const tx = Math.floor(x / TILE_M); const tz = Math.floor(z / TILE_M);
      if (tx < 0 || tz < 0 || tx >= N || tz >= N || land[tz * N + tx] !== 2) continue;
      let nearOwned = false;
      for (let dz = -2; dz <= 2 && !nearOwned; dz++) for (let dx = -2; dx <= 2; dx++) {
        const i2 = tx + dx; const j2 = tz + dz;
        if (i2 >= 0 && j2 >= 0 && i2 < N && j2 < N && land[j2 * N + i2] === 1) { nearOwned = true; break; }
      }
      if (nearOwned || signs.some((sg) => Math.hypot(sg.x * TILE_M - x, sg.z * TILE_M - z) < 4)) continue;
      const r = hash2(i, 713);
      if (r > 0.6) continue;
      const key = r < 0.2 ? `prop:forest_pine_${1 + (i & 1)}` : r < 0.32 ? `prop:forest_round_${1 + (i % 3)}` : r < 0.52 ? `prop:bush_${1 + (i & 1)}`
        : r < 0.57 ? `prop:rock_${1 + (i & 1)}` : 'prop:flower_tuft';
      const big = key.includes('pine') ? 0.8 + hash2(i, 714) * 0.5 : key.includes('round') ? 0.7 + hash2(i, 714) * 0.35
        : key.includes('flower') ? 1.4 : 0.85 + hash2(i, 714) * 0.6;
      out.push({ key, x, z, yaw: hash2(i, 715) * Math.PI * 2, s: big, exp: expansionOf(tx, tz) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Painted textures (typed arrays: they run in node too)

/** How long the painted textures took to make at boot (ms; view.stats().groundBootMs, RD-08). */
export const GROUND_BOOT = { detailMs: 0 };

/** Detail, tileable over 7 m: R grass blades (grey around 0.5), G pebbles and grit for the dirt paths at three
 *  repeats (one texture read serves both: performance-04). RD-08 (QA wave 2): a quieter fine layer (the lawn read as a
 *  high-contrast mottle) under soft 0.5-2 m wear patches, painted straight into a typed array (no canvas: the 55,000
 *  canvas strokes cost ~470 ms of boot on the couple's PC; this is ~20 ms) and wrapping seamlessly at the tile edge. */
export function makeDetailTexture() {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const S = 512;
  const lum = new Float32Array(S * S).fill(128);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const at = (x, y) => (((y % S) + S) % S) * S + (((x % S) + S) % S);
  // soft wear patches 0.5-2 m across (73 px a metre): mown and lush, low contrast (a radial falloff, alpha 0.5 -> 0)
  for (let i = 0; i < 46; i++) {
    const cx = rnd() * S; const cy = rnd() * S; const r = 36 + rnd() * 70;
    const v = 128 + (rnd() - 0.5) * 22;
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        if (d2 >= r2) continue;
        const a = 0.5 * (1 - Math.sqrt(d2) / r);
        const k = at(x, y);
        lum[k] += (v - lum[k]) * a;
      }
    }
  }
  // blade ticks: short strokes with soft edges, light tips and dark gaps, in every direction (the camera turns)
  for (let i = 0; i < 7000; i++) {
    const x0 = rnd() * S; const y0 = rnd() * S;
    const len = 4 + rnd() * 8;
    const ang = rnd() * Math.PI * 2;
    const light = rnd() < 0.5;
    const v = light ? 158 + rnd() * 40 : 74 + rnd() * 28;
    const alpha = light ? 0.5 : 0.42;
    const hw = (1.4 + rnd() * 1.6) / 2;
    const dx = Math.cos(ang) * len; const dy = Math.sin(ang) * len;
    const l2 = dx * dx + dy * dy;
    const minx = Math.floor(Math.min(x0, x0 + dx) - hw - 1); const maxx = Math.ceil(Math.max(x0, x0 + dx) + hw + 1);
    const miny = Math.floor(Math.min(y0, y0 + dy) - hw - 1); const maxy = Math.ceil(Math.max(y0, y0 + dy) + hw + 1);
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5 - x0; const py = y + 0.5 - y0;
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
        const ex = px - dx * t; const ey = py - dy * t;
        const cover = Math.min(1, Math.max(0, hw + 0.5 - Math.sqrt(ex * ex + ey * ey)));
        if (cover <= 0) continue;
        const k = at(x, y);
        lum[k] += (v - lum[k]) * alpha * cover;
      }
    }
  }
  // pebbles: a 3 x 3 repeat of grit and small stones (S / 3 px = 2.33 m per repeat)
  const P = Math.round(S / 3);
  const peb = new Float32Array(P * P).fill(0.5);
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) peb[j * P + i] = 0.46 + 0.08 * hash2(i >> 3, j >> 3) + 0.06 * hash2(i, j);
  for (let k = 0; k < 900; k++) {
    const cx = rnd() * P; const cy = rnd() * P; const r = 1 + rnd() * 3.2; const v = rnd() < 0.55 ? 0.82 : 0.24;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.hypot(dx, dy) / r;
      if (d > 1) continue;
      const i = ((Math.floor(cx + dx) % P) + P) % P; const jj = ((Math.floor(cy + dy) % P) + P) % P;
      peb[jj * P + i] = peb[jj * P + i] * d + v * (1 - d);
    }
  }
  const data = new Uint8Array(S * S * 4);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const k = (j * S + i) * 4;
      data[k] = Math.round(Math.min(255, Math.max(0, lum[j * S + i])));
      data[k + 1] = Math.round(255 * peb[(j % P) * P + (i % P)]);
      data[k + 2] = 128;
      data[k + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  GROUND_BOOT.detailMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 10) / 10;
  return t;
}

/** Tileable multi-scale value noise: R low, G mid, B high frequency, A cloud field. */
function makeNoiseTexture() {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const per = (x, z, p) => {
    // periodic value noise over a p x p lattice
    const ix = Math.floor(x); const iz = Math.floor(z);
    const fx = fade(x - ix); const fz = fade(z - iz);
    const h = (a, b) => hash2(((a % p) + p) % p, ((b % p) + p) % p);
    const a = h(ix, iz); const b = h(ix + 1, iz); const c = h(ix, iz + 1); const d = h(ix + 1, iz + 1);
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  };
  const oct = (u, v, base, n) => {
    let s = 0; let a = 0.5; let f = base; let tot = 0;
    for (let i = 0; i < n; i++) { s += a * per(u * f, v * f, f); tot += a; a *= 0.5; f *= 2; }
    return s / tot;
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = i / S; const v = j / S;
      const k = (j * S + i) * 4;
      data[k] = Math.round(255 * oct(u, v, 4, 3));
      data[k + 1] = Math.round(255 * oct(u + 0.37, v + 0.11, 12, 3));
      data[k + 2] = Math.round(255 * oct(u + 0.71, v + 0.53, 40, 2));
      data[k + 3] = Math.round(255 * oct(u + 0.19, v + 0.83, 3, 4));
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Bilinear sample of channel `c` of an RGBA8 texture (S x S) at uv, as the GPU's LinearFilter does (repeat or clamp). */
function texel(data, S, u, v, c, repeat) {
  let x = u * S - 0.5; let y = v * S - 0.5;
  const x0 = Math.floor(x); const y0 = Math.floor(y); const fx = x - x0; const fy = y - y0;
  const at = (i, j) => {
    if (repeat) { i = ((i % S) + S) % S; j = ((j % S) + S) % S; } else { i = Math.min(S - 1, Math.max(0, i)); j = Math.min(S - 1, Math.max(0, j)); }
    return data[(j * S + i) * 4 + c] / 255;
  };
  const a = at(x0, y0); const b = at(x0 + 1, y0); const cc = at(x0, y0 + 1); const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (cc - a) * fy + (a - b - cc + d) * fx * fy;
}
/**
 * Wave 5 (frogs after rain): the ground shader's puddle field in JS (GROUND_FRAG: the domain warp, the two rotated noise
 * scales, the path boost; `low` = the HH_GROUND_LOW twin), on a 1 m grid where `owned(x, z)`, off the paths and every
 * footprint; local peaks above the deep-puddle level, the deepest first, at least `gap` m apart. Pure (given the data).
 */
export function findPuddles(noise, gm, GMS, low, owned, max = 6, gap = 8) {
  const NS = 256;
  const cand = [];
  for (let z = FARM_MIN * TILE_M + 0.5; z < FARM_MAX * TILE_M; z += 1) {
    for (let x = FARM_MIN * TILE_M + 0.5; x < FARM_MAX * TILE_M; x += 1) {
      if (!owned(x, z)) continue;
      const gu = x / W; const gv = z / W;
      const gr = texel(gm, GMS, gu, gv, 0, false); const gg = texel(gm, GMS, gu, gv, 1, false);
      if (gr > 0.05 || gg > 0.3) continue;
      let qx = x; let qz = z;
      if (!low) {
        const wu = x * 0.0066 + 0.57; const wv = z * 0.0071 + 0.57;
        qx += (texel(noise, NS, wu, wv, 1, true) - 0.5) * 18; qz += (texel(noise, NS, wu, wv, 3, true) - 0.5) * 18;
      }
      // mat2( a, b, c, d ) is column-major in GLSL: M * v = ( a vx + c vy, b vx + d vy )
      const nu = (0.891 * qx - 0.454 * qz) / 72; const nv = (0.454 * qx + 0.891 * qz) / 72;
      const nzB = texel(noise, NS, nu, nv, 2, true);
      const n2B = low ? texel(noise, NS, nu, nv, 3, true)
        : texel(noise, NS, (0.485 * qx - 0.875 * qz) / 23 + 0.31, (0.875 * qx + 0.485 * qz) / 23 + 0.31, 2, true);
      const v = n2B * 0.55 + nzB * 0.45 + gg * 0.16;
      if (v > 0.785) cand.push({ x, z, v });
    }
  }
  cand.sort((a, b) => b.v - a.v || a.x - b.x || a.z - b.z);
  const out = [];
  for (const c of cand) {
    if (out.length >= max) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < gap)) continue;
    out.push({ x: c.x, z: c.z, v: +c.v.toFixed(3) });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Terrain mesh: dense (2 m) over the farm and its ring, coarse (8 m) toward the horizon.
// The farm and its margin are flat ([6, 122] m): 8 m cells there; 2-3 m where hills start, the river and the
// lake bend; 8 m toward the horizon.
function axis(fine) {
  const out = [];
  for (let v = -200; v < -40; v += 8) out.push(v);
  for (let v = -40; v < 6; v += 3) out.push(v);
  for (let v = 6; v < 118; v += 8) out.push(v);
  for (let v = 118; v < fine; v += 2) out.push(v);
  for (let v = fine; v <= 336; v += 8) out.push(v);
  return out;
}

/** Extra vertex rows where the M2 land is shaped finer than the 8 m farm grid (wave 3): the ponds' banks and each
 *  terrace riser's foot and lip (a crisp wall, not a 3 m ramp). Sorted, without near-duplicates (pure). */
export function refinedAxis(base, ranges, points = []) {
  const out = [...base, ...points];
  for (const [a, b, st] of ranges) for (let v = a; v <= b + 1e-6; v += st) out.push(Math.round(v * 100) / 100);
  out.sort((p, q) => p - q);
  return out.filter((v, i) => i === 0 || v - out[i - 1] > 0.15);
}
function buildTerrain() {
  const T = TERRACES;
  const risers = [];
  for (let i = 0; i < T.n; i++) { const z = T.z1 - i * T.step; risers.push(z + 0.05, z - T.riser * T.step - 0.05, z - T.riser * T.step * 0.5); }
  const xs = refinedAxis(axis(214), [[POND.x - POND.rx * 1.45, POND.x + POND.rx * 1.45, 1.5], [ORCHARD_POND.x - 7, ORCHARD_POND.x + 7, 1.5]]);
  const zs = refinedAxis(axis(206), [[POND.z - POND.rz * 1.45, POND.z + POND.rz * 1.45, 1.5], [ORCHARD_POND.z - 6, ORCHARD_POND.z + 6, 1.5]], risers);
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = (j * nx + i) * 3;
      pos[k] = xs[i]; pos[k + 1] = heightAt(xs[i], zs[j]); pos[k + 2] = zs[j];
    }
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let n = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i; const b = a + 1; const c = a + nx; const d = c + 1;
      idx[n++] = a; idx[n++] = c; idx[n++] = b;
      idx[n++] = b; idx[n++] = c; idx[n++] = d;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// sRGB hex -> a GLSL vec3 literal of the LINEAR colour, computed once here (the shader used pow(c, 2.2) on
// constants per pixel: performance-04)
const glslLin = (hex) => {
  const c = new THREE.Color(hex);              // ColorManagem…12873 tokens truncated…e odd rock at ~0.6 of the forest's
    // density (FV2's unbought land). Buying the parcel clears it with a puff of dust per tree (visual-01).
    const list = wildOnSale(land, signs, (tx, tz) => expansionOfTile(tx, tz));
    const sc = new THREE.Vector3();
    for (const w of list) {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.yaw);
      m4.compose(new THREE.Vector3(w.x, 0, w.z), q, sc.setScalar(w.s));
      built.wild.push(scenery.add(w.key, m4));
    }
    built.wildList = list;
    if (clearing && fx) {
      const keep = new Set(list.map((w) => `${w.x},${w.z}`));
      const gone = prevWild.filter((w) => !keep.has(`${w.x},${w.z}`) && !w.key.includes('flower'));
      gone.slice(0, 24).forEach((w, k) => {
        const pos = new THREE.Vector3(w.x, 0, w.z);
        setTimeout(() => fx.play({ e: 'cleared' }, pos), k * 45);
      });
    }
  }

  /** The live expansion (owned or not) covering a tile. */
  function expansionOfTile(x, z) {
    for (const e of CONTENT.expansions.values()) {
      if (!isLandRow(e)) continue;
      for (const [rx, rz, rw, rd] of e.rects) if (x >= rx && z >= rz && x < rx + rw && z < rz + rd) return e.id;
    }
    return null;
  }

  let blobDir = null;                            // mobile wave: the snapped sun direction of the blob shadows
  const BLOB_KINDS = new Set(['building', 'home', 'landmark', 'tree', 'decor']);
  function blobHeight(def) {
    if (def.kind === 'tree') return 5;
    const key = models.keyOf(def.id);
    const h = key ? models.boundsOf(key).max.y : 0;
    return def.kind === 'decor' ? Math.min(3, h) : Math.min(9, h || 4);
  }
  // Footprint AO + paths from the objects (debounced to one rebuild per frame).
  function rebuildMap() {
    dirtyMap = false;
    for (let i = 0; i < GM * GM; i++) { gmData[i * 4] = 0; gmData[i * 4 + 1] = 0; }
    occupied.fill(0);
    if (!state) { groundMap.needsUpdate = true; return; }
    const ao = new Float32Array(GM * GM);
    const path = new Float32Array(GM * GM);
    footSig.clear();
    rims.length = 0;
    for (const [id, o] of Object.entries(state.farm.objects)) {
      const def = defOf(o.def);
      if (!def || def.layer === 'none' || !Number.isFinite(o.x)) continue;
      // a grown home's footprint is its whole paddock (wave 4b: the rules' objFootprint)
      const [w, d] = footOf(o, def);
      footSig.set(id, footSigOf(o, def));
      for (let j = o.z; j < o.z + d; j++) for (let i = o.x; i < o.x + w; i++) if (i >= 0 && j >= 0 && i < N && j < N) occupied[j * N + i] = 1;
      if (def.layer === 'ground') {
        // paths: fill the tiles (4 texels each); the shader roughs up the edge. A Greenhouse frame (a ground-layer
        // landmark round its own plots) gets a lighter gravel floor instead.
        const v = def.greenhouse ? 0.45 : 1;
        for (let j = o.z * 4; j < (o.z + d) * 4; j++) for (let i = o.x * 4; i < (o.x + w) * 4; i++) if (i >= 0 && j >= 0 && i < GM && j < GM) path[j * GM + i] = v;
        continue;
      }
      // grass grows up against fences and foundations (visual-02): clusters along the outside of the footprint
      if (def.kind !== 'plot' && def.kind !== 'debris') rims.push({ id, x: o.x, z: o.z, w, d });
      // trodden earth in front of every door and gate (visual-after A8): a soft worn patch on the front middle tile
      if (def.kind === 'building' || def.kind === 'home' || def.kind === 'landmark') {
        const r = ((o.rot || 0) % 4 + 4) % 4;
        const fx = [o.x + w / 2, o.x + w + 0.45, o.x + w / 2, o.x - 0.45][r] * 4;
        const fz = [o.z + d + 0.45, o.z + d / 2, o.z - 0.45, o.z + d / 2][r] * 4;
        const R = 6;                                  // RD-08: a 3 m apron of worn earth
        for (let j = Math.floor(fz - R); j <= Math.ceil(fz + R); j++) {
          for (let i = Math.floor(fx - R); i <= Math.ceil(fx + R); i++) {
            if (i < 0 || j < 0 || i >= GM || j >= GM) continue;
            const dd = Math.hypot((i + 0.5 - fx) * 1.2, j + 0.5 - fz) / R;
            if (dd < 1) path[j * GM + i] = Math.max(path[j * GM + i], 0.55 * (1 - dd * dd));
          }
        }
      }
      const blob = blobDir && BLOB_KINDS.has(def.kind) ? blobShadow(o, w, d, blobHeight(def), blobDir) : null;
      if (blob) {
        // texels are 0.5 m: walk the blob's box and add a soft elliptical falloff
        const ext = Math.max(blob.la, blob.lb);
        for (let j = Math.floor((blob.cz - ext) * 2); j <= Math.ceil((blob.cz + ext) * 2); j++) {
          for (let i = Math.floor((blob.cx - ext) * 2); i <= Math.ceil((blob.cx + ext) * 2); i++) {
            if (i < 0 || j < 0 || i >= GM || j >= GM) continue;
            const px = (i + 0.5) / 2 - blob.cx; const pz = (j + 0.5) / 2 - blob.cz;
            const a = (px * blob.ux + pz * blob.uz) / blob.la;
            const b = (px * -blob.uz + pz * blob.ux) / blob.lb;
            const q = 1 - (a * a + b * b);
            if (q <= 0) continue;
            const v = q * q * blob.k;
            ao[j * GM + i] = Math.min(1, ao[j * GM + i] + v * (1 - ao[j * GM + i]));
          }
        }
      }
      const k = def.kind === 'plot' ? 0.45 : def.kind === 'decor' ? 0.5 : def.kind === 'debris' ? 0.55 : def.kind === 'tree' ? 0.7 : 0.9;
      // soft rounded rectangle: the footprint plus ~0.7 m, falling off smoothly
      const cx = (o.x + w / 2) * 4; const cz = (o.z + d / 2) * 4;
      const hx = w * 2 + 0.6; const hz = d * 2 + 0.6;
      const pad = def.kind === 'plot' ? 1.2 : 2.6;
      for (let j = Math.floor(cz - hz - pad); j <= Math.ceil(cz + hz + pad); j++) {
        for (let i = Math.floor(cx - hx - pad); i <= Math.ceil(cx + hx + pad); i++) {
          if (i < 0 || j < 0 || i >= GM || j >= GM) continue;
          const qx = Math.max(Math.abs(i + 0.5 - cx) - hx, 0);
          const qz = Math.max(Math.abs(j + 0.5 - cz) - hz, 0);
          const dd = Math.hypot(qx, qz);
          const inside = Math.max(Math.abs(i + 0.5 - cx) / hx, Math.abs(j + 0.5 - cz) / hz);
          const v = (dd > 0 ? Math.max(0, 1 - dd / pad) ** 2 : 1) * k * (inside < 1 ? 1 : 1);
          ao[j * GM + i] = Math.min(1, ao[j * GM + i] + v * (1 - ao[j * GM + i]));
        }
      }
    }
    // blur the path mask a little so its edge has width for the noise to bite into
    for (let j = 0; j < GM; j++) {
      for (let i = 0; i < GM; i++) {
        let s = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const x = Math.min(GM - 1, Math.max(0, i + di)); const z = Math.min(GM - 1, Math.max(0, j + dj));
          s += path[z * GM + x];
        }
        gmData[(j * GM + i) * 4] = Math.round(ao[j * GM + i] * 255);
        gmData[(j * GM + i) * 4 + 1] = Math.round((s / 9) * 255);
      }
    }
    gmStamp++;
    groundMap.needsUpdate = true;
    dirtyTufts = true;
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const tint = new THREE.Color();
  /** farm.weeds.t ({'x,z': 1}, rules weeds.js) -> the cleared tiles; the tufts rebuild only when the set changed. */
  function readWeeds(s, force = false) {
    const t = s && s.farm && s.farm.weeds && typeof s.farm.weeds.t === 'object' && s.farm.weeds.t ? s.farm.weeds.t : null;
    const keys = t ? Object.keys(t) : [];
    const sig = `${keys.length}|${keys.length ? keys[keys.length - 1] : ''}|${s?.farm?.weeds?.n ?? ''}`;
    if (!force && sig === weedSig) return;
    weedSig = sig;
    weedCleared.fill(0);
    for (const k of keys) {
      const i = k.indexOf(',');
      const x = Number(k.slice(0, i)); const z = Number(k.slice(i + 1));
      if (Number.isInteger(x) && Number.isInteger(z) && x >= 0 && z >= 0 && x < N && z < N && t[k]) weedCleared[z * N + x] = 1;
    }
    dirtyTufts = true;
  }

  function rebuildTufts() {
    dirtyTufts = false;
    if (!land) return;
    const counts = tuftMeshes.map(() => 0);
    const caps = tuftKinds.map((k) => Math.ceil(tuftCap * k.room));
    weedShown.fill(0);
    const put = (k, x, y, z, sc, a, cc) => {
      if (counts[k] >= caps[k] || counts[k] >= tuftMeshes[k].instanceMatrix.count) return;
      const wx = Math.floor(x / TILE_M); const wz = Math.floor(z / TILE_M);
      if (wx >= 0 && wz >= 0 && wx < N && wz < N && land[wz * N + wx] === 1) {
        if (weedCleared[wz * N + wx]) return;                      // pulled: this tile stays tidy for good
        weedShown[wz * N + wx] = 1;
      }
      q.setFromAxisAngle(yAxis, a);
      s3.setScalar(sc);
      m4.compose(v3.set(x, y, z), q, s3);
      tuftMeshes[k].setMatrixAt(counts[k], m4);
      tint.setRGB(0.88 + cc * 0.24, 0.92 + (sc % 0.1), 0.88 + (1 - cc) * 0.16);
      tuftMeshes[k].setColorAt(counts[k], tint);
      counts[k]++;
    };
    const ownedFree = (tx, tz) => tx >= 0 && tz >= 0 && tx < N && tz < N && land[tz * N + tx] === 1 && !occupied[tz * N + tx];
    // 1) clusters of 3-7 tufts hugging fences and foundations (first: they matter most to the look)
    for (const r of rims) {
      const h0 = hash2(r.x * 31 + r.z, r.w * 7 + r.d);
      const per = 2 * (r.w + r.d) + 4;
      for (let k = 0; k < per; k++) {
        if (hash2(k, Math.floor(h0 * 1e6)) > 0.45) continue;
        // a tile just outside the footprint, walking around it
        const side = k % 4; const t = Math.floor(k / 4);
        const tx = side === 0 ? r.x + Math.min(t, r.w - 1) : side === 1 ? r.x + r.w : side === 2 ? r.x + Math.min(t, r.w - 1) : r.x - 1;
        const tz = side === 0 ? r.z - 1 : side === 1 ? r.z + Math.min(t, r.d - 1) : side === 2 ? r.z + r.d : r.z + Math.min(t, r.d - 1);
        if (!ownedFree(tx, tz)) continue;
        // the cluster's centre: 0.2-0.6 m off the footprint edge, along the edge at random
        const along = hash2(k, 911 + tx) * TILE_M;
        const off = 0.2 + hash2(k, 912 + tz) * 0.4;
        let cx; let cz;
        if (side === 0) { cx = tx * TILE_M + along; cz = (tz + 1) * TILE_M - off; } else if (side === 2) { cx = tx * TILE_M + along; cz = tz * TILE_M + off; }
        else if (side === 1) { cx = tx * TILE_M + off; cz = tz * TILE_M + along; } else { cx = (tx + 1) * TILE_M - off; cz = tz * TILE_M + along; }
        const n = 3 + Math.floor(hash2(tx, tz) * 5);
        for (let i = 0; i < n; i++) {
          const a = hash2(i, tx * 97 + tz) * Math.PI * 2; const rr = 0.12 + hash2(tz, i * 13 + tx) * 0.42;
          const kind = i === n - 1 && hash2(tx + i, tz) < 0.5 ? 2 + (i & 1) : (i % 3 === 0 ? 1 : 0);
          put(kind, cx + Math.cos(a) * rr, 0, cz + Math.sin(a) * rr, 0.7 + hash2(i, tz) * 0.45, a * 3.1, hash2(tx, i));
        }
      }
    }
    // 2) the woodland verge (visual-after A4): clusters of 3-6 tufts just outside the farm fence on about half its
    // edges, with 1-2 m gaps between them, so the farm's rim reads as long grass meeting the trees
    for (const [x0, z0, x1, z1] of boundaryEdges(land)) {
      const hv = hash2(x0 * 53 + x1, z0 * 29 + z1);
      if (hv > 0.5) continue;
      const horiz = z0 === z1;
      // which side is outside: the tile across the edge that is not owned
      const inX = horiz ? x0 : Math.min(x0, x1);
      const ownedBelow = horiz && z0 < N && land[z0 * N + inX] === 1;
      const ownedRight = !horiz && x0 < N && land[z0 * N + x0] === 1;
      const ox = horiz ? 0 : (ownedRight ? -1 : 1);
      const oz = horiz ? (ownedBelow ? -1 : 1) : 0;
      const n = 3 + Math.floor(hv * 8);
      for (let i = 0; i < n; i++) {
        const along = (0.15 + 0.7 * hash2(i, x0 * 7 + z0)) * TILE_M;
        const out = 0.35 + hash2(z0 + i, x0 * 3) * 1.1;
        const px = (horiz ? x0 * TILE_M + along : x0 * TILE_M) + ox * out;
        const pz = (horiz ? z0 * TILE_M : z0 * TILE_M + along) + oz * out;
        put(i % 4 === 3 ? 2 + (i & 1) : (i % 3 === 0 ? 1 : 0), px, 0, pz, 0.8 + hash2(i, z0) * 0.5, hash2(x0, i) * 6.28, hash2(i, x0));
      }
    }
    // 3) the Hollow Meadow (Restoration 3's land, GDD §5.9: "a wildflower meadow"): drifts of wild flowers every
    // ~3 m, before and after it joins the farm (never on a tile something stands on)
    {
      const [mx, mz, hx, hz] = PLACES.meadow.pad;
      for (let gz = mz - hz + 1.5; gz < mz + hz - 1; gz += 3.1) {
        for (let gx = mx - hx + 1.5; gx < mx + hx - 1; gx += 3.1) {
          const k = Math.round(gx * 17 + gz * 131);
          if (hash2(k, 81) < 0.25) continue;                       // a gap here and there
          const cx = gx + (hash2(k, 82) - 0.5) * 2.4; const cz = gz + (hash2(k, 83) - 0.5) * 2.4;
          const tx = Math.floor(cx / TILE_M); const tz = Math.floor(cz / TILE_M);
          if (tx >= 0 && tz >= 0 && tx < N && tz < N && occupied[tz * N + tx]) continue;
          const n = 4 + Math.floor(hash2(k, 84) * 4);
          for (let i = 0; i < n; i++) {
            const a = hash2(k + i, 85) * Math.PI * 2; const r = 0.15 + hash2(k + i, 86) * 0.8;
            put(i % 3 === 0 ? 0 : [2, 3, 4][(k + i) % 3], cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r, 1.1 + hash2(i, k) * 0.5, a * 2.7, hash2(k, i));
          }
        }
      }
    }
    // 3b) each owned parcel's own ground (PARCEL_GROUND): drifts of its character every ~3.6 m, never on a tile something
    // stands on or beside a plot (the field stays tidy)
    if (charOf) {
      for (const e of CONTENT.expansions.values()) {
        const k = PARCEL_GROUND_IDS.indexOf(e.id);
        if (k < 0) continue;
        const ch = PARCEL_GROUND_LIST[k];
        for (const [rx, rz, rw, rd] of e.rects) {
          if (charOf[rz * N + rx] !== k + 1) continue;
          for (let gz = rz * TILE_M + 1.2; gz < (rz + rd) * TILE_M - 0.6; gz += 3.6) {
            for (let gx = rx * TILE_M + 1.2; gx < (rx + rw) * TILE_M - 0.6; gx += 3.6) {
              const h0 = Math.round(gx * 23 + gz * 151);
              if (hash2(h0, 87) > ch.share + 0.15) continue;
              const cx = gx + (hash2(h0, 88) - 0.5) * 2.6; const cz = gz + (hash2(h0, 89) - 0.5) * 2.6;
              const tx = Math.floor(cx / TILE_M); const tz = Math.floor(cz / TILE_M);
              if (!ownedFree(tx, tz)) continue;
              const nb = (dx, dz) => { const x = tx + dx; const z = tz + dz; return x >= 0 && z >= 0 && x < N && z < N && occupied[z * N + x]; };
              if (nb(1, 0) || nb(-1, 0) || nb(0, 1) || nb(0, -1)) continue;
              const n = 2 + Math.floor(hash2(h0, 90) * 3);
              for (let i = 0; i < n; i++) {
                const a = hash2(h0 + i, 91) * Math.PI * 2; const r = 0.1 + hash2(h0 + i, 92) * 0.6;
                const kind = ch.kinds[Math.floor(hash2(h0 + i, 93) * ch.kinds.length)];
                put(kind, cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r, 0.85 + hash2(i, h0) * 0.4, a * 2.3, hash2(h0, i));
              }
            }
          }
        }
      }
    }
    // 4) the scattered meadow: lush on wild land, a light scatter on the owned lawn (visual-02: keep 42 %); Farm Beauty
    // turns some lawn tufts into wild flowers, and the Hollow Meadow is starred with them
    for (const c of candidates) {
      const tx = Math.floor(c.x / TILE_M); const tz = Math.floor(c.z / TILE_M);
      const inside = tx >= 0 && tz >= 0 && tx < N && tz < N;
      const lt = inside ? land[tz * N + tx] : 0;
      let kind = c.kind;
      const meadow = padDist(c.x, c.z, PLACES.meadow.pad) < 0;
      const own = lt === 1 && charOf ? charOf[tz * N + tx] : 0;
      if (lt === 1) {
        if (occupied[tz * N + tx] || c.c > (meadow ? 0.6 : own ? 0.5 : 0.42)) continue;
        // keep a clear rim around plots (the clusters above dress buildings and fences)
        const nb = (dx, dz) => { const x = tx + dx; const z = tz + dz; return x >= 0 && z >= 0 && x < N && z < N && occupied[z * N + x]; };
        if (c.c > 0.12 && (nb(1, 0) || nb(-1, 0) || nb(0, 1) || nb(0, -1))) continue;
        if (kind < 2 && hash2(Math.round(c.x * 10), Math.round(c.z * 10)) < flowerBoost) kind = c.c < 0.14 ? 2 : c.c < 0.28 ? 3 : 4;
      } else if (lt === 0 && c.c > 0.7 && !meadow) continue;
      if (meadow && kind < 2 && c.c < 0.55) kind = c.c < 0.3 ? 2 : 3;
      // the parcel's own ground: about half its tufts become its character (PARCEL_GROUND)
      if (own) {
        const ch = PARCEL_GROUND_LIST[own - 1];
        const r = hash2(Math.round(c.x * 7), Math.round(c.z * 7));
        if (r < ch.share) kind = ch.kinds[Math.floor(hash2(Math.round(c.z * 5), Math.round(c.x * 3)) * ch.kinds.length)];
      }
      if (lt !== 1 && padMask(c.x, c.z, 0) > 0 && !meadow && c.c > 0.25) continue;     // the places' mown pads stay neat
      if (lt !== 1 && mown.length && c.c > 0.3 && mown.some((p) => padDist(c.x, c.z, p) < 0)) continue;
      const big = lt === 1 ? 1.0 : lt === 0 ? 1.15 : 1.25;
      put(kind, c.x, c.y, c.z, c.s * big, c.a, c.c);
    }
    tuftMeshes.forEach((m, i) => {
      m.visible = counts[i] > 0;
      m.userData.full = counts[i];
      m.count = Math.round(counts[i] * bandK);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }

  const hlColors = { brush: '#FFFFFF', paint: '#FFFFFF', valid: '#58D66A', invalid: '#E5534B', harvest: '#FFE27A', water: '#6FD3E6' };
  const hl = createHighlight(layers.gridFx);
  let hlTiles = [];

  return {
    terrain,
    water,
    uniforms: U,
    setState(s) {
      state = s;
      rebuildLand(s.farm.expansions, { extra: rewardLandRects(s) });
      dirtyMap = true;
      readWeeds(s, true);
    },
    sync(ids, topics, s) {
      state = s;
      readWeeds(s, topics.has('*'));
      if (topics.has('expansions') || topics.has('restore') || topics.has('*')) rebuildLand(s.farm.expansions, { clear: !topics.has('*'), extra: rewardLandRects(s) });
      if (topics.has('*')) { dirtyMap = true; return; }
      // Only footprints matter here (AO, paths, tuft clearings): planting or harvesting a crop changes
      // nothing, so a drag-harvest over 70 plots never rebuilds the map.
      for (const id of ids) {
        const o = Object.hasOwn(s.farm.objects, id) ? s.farm.objects[id] : null;
        const sig = o && Number.isFinite(o.x) ? footSigOf(o, defOf(o.def)) : null;
        if ((footSig.get(id) ?? null) !== sig) { dirtyMap = true; break; }
      }
    },
    /** Placement grid fades in/out over 250 ms. */
    grid(visible) { gridGoal = visible ? 1 : 0; },
    /** The ghost's centre in tiles (the grid is drawn around it), or null. */
    gridFocus(x, z) {
      if (Number.isFinite(x) && Number.isFinite(z)) U.uGhost.value.set(x * TILE_M, z * TILE_M, 1);
      else U.uGhost.value.z = 0;
    },
    setFx(f) { fx = f; },
    /** Tiles [[x, z], ...] to highlight; style 'brush' | 'valid' | 'invalid' | 'harvest' | 'water' | '#hex'. */
    highlight(tiles, style = 'brush') {
      hlTiles = Array.isArray(tiles) ? tiles.filter((t) => Array.isArray(t) && Number.isInteger(t[0]) && Number.isInteger(t[1])) : [];
      hl.set(hlTiles, hlColors[style] || (typeof style === 'string' && /^#[0-9a-fA-F]{6}$/.test(style) ? style : '#FFFFFF'));
    },
    setHaze(rgb) { U.uHaze.value.setRGB(rgb[0], rgb[1], rgb[2]); },
    /** Wave 3 (M2): which land features are the farm's: `owners` = a Set of expansion ids and 'restore:<id>' keys.
     *  Their pads are mown, their paths painted, the Stable Paddock's riding track raked. */
    setFeatures(owners) {
      const has = (k) => Boolean(owners && owners.has(k));
      [...PAD_KEYS, ...Object.keys(MOWN_PADS)].forEach((k, i) => { if (i >= 5) U.uPadOn.value[i] = has(PAD_OWNER[k]) ? 1 : 0; });
      const sig = [...Object.keys(MOWN_PADS), 'paddock', 'picnic'].filter((k) => has(PAD_OWNER[k])).join(',');
      if (sig !== mownSig) { mownSig = sig; mown = Object.keys(MOWN_PADS).filter((k) => has(PAD_OWNER[k])).map((k) => MOWN_PADS[k]); dirtyTufts = true; }
      FEATURE_TRACKS.forEach((t, i) => { U.uTrackOn.value[TRACKS.length + i] = has(t[4]) ? 1 : 0; });
      U.uOvalOn.value = has('stable_paddock') ? 1 : 0;
    },
    setCloud(amount) { U.uCloudAmt.value = amount; },
    /** Wave 4 (owner wish 12): puddles (0..1, fill and dry with the weather) and the rain on them (0..1: rings). */
    setRain(puddle, rain) { U.uPuddle.value = Math.max(0, Math.min(1, puddle || 0)); U.uRainNow.value = Math.max(0, Math.min(1, rain || 0)); },
    setQuality(qt) { tuftCap = TUFTS[qt] || TUFTS.high; dirtyTufts = true; groundTier(qt); },
    setBlobShadows(dir) {
      let next = null;
      if (Array.isArray(dir) && dir.length === 3 && dir.every(Number.isFinite)) {
        // snapped to 10 deg of azimuth and elevation: a rebuild every couple of minutes as the day turns, not per frame
        const az = Math.round(Math.atan2(dir[2], dir[0]) / (Math.PI / 18)) * (Math.PI / 18);
        const el = Math.max(0.35, Math.round(Math.asin(Math.max(-1, Math.min(1, dir[1] / Math.hypot(...dir)))) / (Math.PI / 18)) * (Math.PI / 18));
        next = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
      }
      const same = (a, b) => (a === b) || (a && b && a.every((x, i) => Math.abs(x - b[i]) < 1e-6));
      if (same(next, blobDir)) return;
      blobDir = next;
      dirtyMap = true;
    },
    /** Farm Beauty stars (0..5): more of the lawn's tufts flower (GDD §5.9 ambience). */
    setBeauty(stars) {
      const k = [0, 0.05, 0.09, 0.13, 0.18, 0.22][Math.max(0, Math.min(5, stars | 0))];
      if (k !== flowerBoost) { flowerBoost = k; dirtyTufts = true; }
    },
    /** Zoom band: tufts are stored in random order, so lowering the count thins them evenly. */
    setBand(band) {
      // the far band keeps 45 % of the tufts: the overview still has grass texture (visual-after #2)
      bandK = band === 'far' ? 0.45 : band === 'mid' ? 0.65 : 1;
      for (const m of tuftMeshes) if (Number.isFinite(m.userData.full)) m.count = Math.round(m.userData.full * bandK);
    },
    ownedAt(x, z) { return Boolean(land && x >= 0 && z >= 0 && x < N && z < N && land[z * N + x] === 1); },
    /** Wave 4 (owner wish F): an owned tile whose wild tufts (weeds) this screen draws and nobody pulled yet. */
    weedAt(x, z) {
      return Boolean(land && Number.isInteger(x) && Number.isInteger(z) && x >= 0 && z >= 0 && x < N && z < N && land[z * N + x] === 1
        && weedShown[z * N + x] && !weedCleared[z * N + x]);
    },
    landAt(x, z) { return land && x >= 0 && z >= 0 && x < N && z < N ? land[z * N + x] : 0; },
    /**
     * Wave 5 (frogs after rain): where the rain leaves puddles on the farm's own lawn, the deepest first: the ground
     * shader's puddle field (its noise and the ground map, the same formula and tier) evaluated in JS on a 1 m grid
     * over owned land, off paths and footprints; peaks at least `gap` m apart. [{ x, z, v }] (metres). Cached per land
     * and tier: a few ms once per change.
     */
    puddleSpots(max = 6, gap = 8) {
      const low = Boolean(mat.defines && 'HH_GROUND_LOW' in mat.defines);
      const key = `${low}|${max}|${gap}|${land ? land.reduce((a, v, i) => (v === 1 ? (a * 31 + i) >>> 0 : a), 7) : 0}|${gmStamp}`;
      if (puddleCache && puddleCache.key === key) return puddleCache.spots;
      const spots = land ? findPuddles(tex.noise.image.data, gmData, GM, low, (x, z) => land[Math.floor(z / TILE_M) * N + Math.floor(x / TILE_M)] === 1, max, gap) : [];
      puddleCache = { key, spots };
      return spots;
    },
    /** The live expansion for sale that covers tile (x, z), or null. */
    expansionAt(x, z) {
      if (!land || this.landAt(x, z) !== 2) return null;
      for (const e of CONTENT.expansions.values()) {
        // wave 5: the big row on sale (never a retired small parcel: the card buys the row its land belongs to)
        if (!isLandRow(e) || (state && state.farm.expansions.includes(e.id))) continue;
        for (const [rx, rz, rw, rd] of e.rects) if (x >= rx && z >= rz && x < rx + rw && z < rz + rd) return e.id;
      }
      return null;
    },
    /** Owned land's bounding box in tiles (camera pan bounds). */
    bounds() {
      let x0 = N; let z0 = N; let x1 = 0; let z1 = 0;
      if (land) for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (land[z * N + x] === 1) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x + 1); z1 = Math.max(z1, z + 1); }
      return x1 > x0 ? { x0, z0, x1, z1 } : { x0: FARM_MIN, z0: FARM_MIN, x1: FARM_MAX, z1: FARM_MAX };
    },
    update(dt) {
      let want = 0;
      if (dirtyMap) rebuildMap();
      if (dirtyTufts) rebuildTufts();
      const g = U.uGrid.value;
      if (g !== gridGoal) {
        U.uGrid.value = gridGoal > g ? Math.min(gridGoal, g + dt * 4) : Math.max(gridGoal, g - dt * 4);
        want = 2;
      }
      water.update();
      return want;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// Drag-paint highlight: rounded tile cards floating just above the soil (plots would hide a ground decal),
// one instanced draw, pulsing gently on the 120 BPM attention beat.
function createHighlight(layer) {
  const base = new THREE.PlaneGeometry(TILE_M, TILE_M);
  base.rotateX(-Math.PI / 2);
  const uColor = { value: new THREE.Color('#FFFFFF') };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: { uColor, uTime: WORLD.uTime },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uTime; varying vec2 vUv;
      void main() {
        vec2 q = abs( vUv - 0.5 );
        float r = length( max( q - 0.36, 0.0 ) ) ;
        float d = max( q.x, q.y );
        float box = 1.0 - smoothstep( 0.44, 0.47, d + r * 0.6 );
        float rim = smoothstep( 0.33, 0.43, d ) * box;
        float pulse = 0.85 + 0.15 * sin( uTime * 12.566 );
        gl_FragColor = vec4( mix( uColor, vec3( 1.0 ), rim * 0.25 ), ( box * 0.3 + rim * 0.75 ) * pulse );
        #include <colorspace_fragment>
      }`,
  });
  let cap = 16;
  let mesh = null;
  const build = (n) => {
    if (mesh) { layer.remove(mesh); mesh.dispose(); }
    cap = n;
    mesh = new THREE.InstancedMesh(base, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.name = 'highlight';
    layer.add(mesh);
  };
  build(cap);
  const m4 = new THREE.Matrix4();
  return {
    set(tiles, color) {
      if (tiles.length > cap) build(Math.max(cap * 2, tiles.length));
      tiles.forEach(([x, z], i) => { m4.makeTranslation((x + 0.5) * TILE_M, 0.2, (z + 0.5) * TILE_M); mesh.setMatrixAt(i, m4); });
      mesh.count = tiles.length;
      mesh.instanceMatrix.needsUpdate = true;
      uColor.value.set(color);
    },
    get count() { return mesh.count; },
  };
}

// ---------------------------------------------------------------------------------------------------
// Water: opaque, unlit-ish, depth baked from the terrain height (no depth pre-pass), foam lip at the shore,
// slow rings and sparkling glints (visual-ux-juice §4.9). Tinted by the sky so night water is moonlit.
/** The water sheets: the river and the lake on a 3 x 2 m grid, and the M2 ponds (the Willow Pond, the Orchard Pond)
 *  on a fine 1 m grid of their own, all in ONE geometry (one draw). [x0, x1, z0, z1, dx, dz] metres. */
export const WATER_SHEETS = Object.freeze([
  Object.freeze([-200, 336, 118, 210, 3, 2]),
  Object.freeze([POND.x - POND.rx * 1.3, POND.x + POND.rx * 1.3, POND.z - POND.rz * 1.3, POND.z + POND.rz * 1.3, 1, 1]),
  Object.freeze([ORCHARD_POND.x - ORCHARD_POND.rx * 1.3, ORCHARD_POND.x + ORCHARD_POND.rx * 1.3, ORCHARD_POND.z - ORCHARD_POND.rz * 1.3,
    ORCHARD_POND.z + ORCHARD_POND.rz * 1.3, 1, 1]),
]);

function createWater(layer) {
  const pos = [];
  const depth = [];
  const idx = [];
  for (const [x0, x1, z0, z1, dx, dz] of WATER_SHEETS) {
    const xs = [];
    for (let v = x0; v <= x1 + 1e-6; v += dx) xs.push(v);
    const zs = [];
    for (let v = z0; v <= z1 + 1e-6; v += dz) zs.push(v);
    const nx = xs.length; const nz = zs.length;
    const base = pos.length / 3;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        pos.push(xs[i], WATER_Y, zs[j]);
        depth.push(Math.max(-0.3, Math.min(1, (WATER_Y - heightAt(xs[i], zs[j])) / 1.5)));
      }
    }
    for (let j = 0; j < nz - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const a = base + j * nx + i; const b = a + 1; const c = a + nx; const d = c + 1;
        // skip quads entirely under the bank (saves fill and keeps the far shore clean)
        if (depth[a] < -0.05 && depth[b] < -0.05 && depth[c] < -0.05 && depth[d] < -0.05) continue;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  // RD-10 (QA wave 2): a deeper river #397F94 with muted shallows #78AFAD (the old cyan read as a pool), a quarter of
  // the white sparkle dots, a broken (not ruled) foam line on the banks, and slow rings round the jetty's piles and
  // the barge's hull (setRipples: up to 8 capsules [ax, az, bx, bz, r])
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uShallow: { value: new THREE.Color('#7DB9B5') }, uDeep: { value: new THREE.Color('#3A88A2') },
    uFoam: { value: new THREE.Color('#F4FBF8') }, uLight: { value: new THREE.Color(1, 1, 1) },
    uRip: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uRipR: { value: new Array(8).fill(-1) },
    // G7 (graphics#8, release 1.0): the sky in the water: the sun (or moon) for sharp glints, the horizon colour at
    // grazing angles, and the golden hour's warmth (setSun, from the sky state)
    uSunDir: { value: new THREE.Vector3(-0.55, 0.75, 0.25).normalize() }, uSunCol: { value: new THREE.Color(1, 0.95, 0.85) },
    uSkyCol: { value: new THREE.Color('#D6F1FF') }, uWarm: { value: 0 }, uGlints: { value: 1 },
    uWarmTint: { value: new THREE.Vector3(1.36, 1.04, 0.62) }, uWaveSpeed: { value: 0.7 },
    uWaterFx: { value: 1 },             // 0 = the low version (no wave normal, fresnel, glints): G7's cut-order switch
  }]);
  uniforms.uTime = WORLD.uTime;
  uniforms.uWet = WORLD.uWet;
  gradeUniforms(uniforms);                         // G5: the water is graded like the land
  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */`
      attribute float aDepth;
      varying float vDepth;
      varying vec3 vWorld;
      uniform float uTime;
      #include <fog_pars_vertex>
      void main() {
        vDepth = aDepth;
        vec3 p = position;
        p.y += sin( uTime * 1.5708 + position.x * 0.4 + position.z * 0.3 ) * 0.03;
        vWorld = ( modelMatrix * vec4( p, 1.0 ) ).xyz;
        vec4 mvPosition = modelViewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uWet;
      uniform vec3 uShallow;
      uniform vec3 uDeep;
      uniform vec3 uFoam;
      uniform vec3 uLight;
      uniform vec4 uRip[ 8 ];
      uniform float uRipR[ 8 ];
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uSkyCol;
      uniform float uWarm;
      uniform vec3 uWarmTint;
      uniform float uGlints;
      uniform float uWaveSpeed;
      uniform float uWaterFx;
      varying float vDepth;
      varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        float d = clamp( vDepth, 0.0, 1.0 );
        vec3 col = mix( uShallow, uDeep, smoothstep( 0.05, 0.9, d ) );
        // G7: at golden hour the water warms (a gold multiply: the river turns a deeper, greener teal, never grey)
        col *= mix( vec3( 1.0 ), uWarmTint, uWarm );
        // the sky's part (uWaterFx 0: HEAD's flat water, the cut-order's low version): a uniform branch, skipped whole
        vec3 hhN = vec3( 0.0, 1.0, 0.0 );
        vec3 hhV = normalize( cameraPosition - vWorld );
        if ( uWaterFx > 0.5 ) {
        // a moving two-train wave normal (plus a fine third train): gentle, so only a few facets meet the sun
        vec2 hhP = vWorld.xz;
        float hhA1 = dot( hhP, vec2( 0.83, 0.56 ) ) * 1.9 - uTime * uWaveSpeed;
        float hhA2 = dot( hhP, vec2( -0.47, 0.88 ) ) * 2.7 - uTime * uWaveSpeed * 1.3;
        float hhA3 = dot( hhP, vec2( 0.12, -0.99 ) ) * 4.3 - uTime * uWaveSpeed * 1.7;
        vec2 hhG = vec2( 0.83, 0.56 ) * cos( hhA1 ) * 0.1 + vec2( -0.47, 0.88 ) * cos( hhA2 ) * 0.08 + vec2( 0.12, -0.99 ) * cos( hhA3 ) * 0.06;
        hhN = normalize( vec3( -hhG.x, 1.0, -hhG.y ) );
        // the sky at grazing angles (fresnel, at most 25 %: the farm camera looks down, so it is subtle)
        float hhF = min( 0.25, 0.02 + 0.98 * pow( 1.0 - max( dot( hhN, hhV ), 0.0 ), 5.0 ) );
        col = mix( col, uSkyCol, hhF );
        }
        // a broken foam line: the lip comes and goes along the bank
        float brk = 0.5 + 0.5 * sin( vWorld.x * 0.83 + sin( vWorld.z * 0.57 + vWorld.x * 0.21 ) * 2.4 );
        float lip = ( 1.0 - smoothstep( 0.0, 0.05 + 0.05 * brk, d ) ) * ( 0.45 + 0.55 * brk );
        // G7: soft rings (smoothstep), not ruled white vector lines
        float rings = smoothstep( 0.94, 0.99, sin( d * 26.0 - uTime * 1.6 ) ) * ( 1.0 - smoothstep( 0.0, 0.24, d ) ) * smoothstep( 0.25, 0.45, brk );
        // slow rings round piles and hulls
        float rip = 0.0;
        for ( int i = 0; i < 8; i ++ ) {
          if ( uRipR[ i ] < 0.0 ) continue;
          vec2 pa = vWorld.xz - uRip[ i ].xy; vec2 ba = uRip[ i ].zw - uRip[ i ].xy;
          float hT = clamp( dot( pa, ba ) / max( dot( ba, ba ), 1e-4 ), 0.0, 1.0 );
          float e = length( pa - ba * hT ) - uRipR[ i ];
          if ( e > 0.0 && e < 1.8 ) rip = max( rip, smoothstep( 0.78, 0.93, sin( e * 7.0 - uTime * 2.2 ) ) * ( 1.0 - e / 1.8 ) );
        }
        float hhFoam = max( max( lip, rings ) * 0.75, rip * 0.45 );
        col = mix( col, uFoam, hhFoam );
        col *= uLight;
        // G7: sun glints only where a facet faces the half vector (dot(N, H) > 0.995): sparse, sharp, sun-coloured
        if ( uWaterFx > 0.5 && uGlints > 0.5 ) {
          float hhS = smoothstep( 0.9965, 0.9994, dot( hhN, normalize( normalize( uSunDir ) + hhV ) ) );
          col += uSunCol * hhS * 1.6 * ( 1.0 - 0.6 * uWet ) * ( 1.0 - hhFoam );
        }
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'water';
  mesh.matrixAutoUpdate = false;
  layer.add(mesh);
  return {
    mesh,
    uniforms,
    /** light: linear rgb multiplier from the sky (night moonlight, dusk warmth). */
    setLight(rgb) { uniforms.uLight.value.setRGB(rgb[0], rgb[1], rgb[2]); },
    /** G7: the sun (or moon) for the glints (direction, linear colour x strength), the horizon colour for the grazing
     *  sky, the golden hour's warmth 0..1, and whether glints draw (off on the low tier). */
    setSun(dir, col, sky, warm = 0, glints = true) {
      uniforms.uSunDir.value.set(dir[0], dir[1], dir[2]).normalize();
      uniforms.uSunCol.value.setRGB(col[0], col[1], col[2]);
      uniforms.uSkyCol.value.setRGB(sky[0], sky[1], sky[2]);
      uniforms.uWarm.value = warm;
      uniforms.uGlints.value = glints ? 1 : 0;
    },
    /** Ripple sources (metres): [[ax, az, bx, bz, r], ...] capsules (a pile: a = b), at most 8. */
    setRipples(list) {
      for (let i = 0; i < 8; i++) {
        const r = list[i];
        if (r) { uniforms.uRip.value[i].set(r[0], r[1], r[2], r[3]); uniforms.uRipR.value[i] = r[4]; } else uniforms.uRipR.value[i] = -1;
      }
    },
    update() {},
  };
}
