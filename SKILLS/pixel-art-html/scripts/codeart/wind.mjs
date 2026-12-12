// Wind: one wind for a whole scene, and the ways a plant or a loose thing answers it.
//
// Every motion here only chooses which pixel of the drawing lands where (`p.warp`, `p.sprite`), on 12 fps steps, so the
// colour, the normals and the depth move together and no pixel is ever cut, blended or invented. Everything a frame needs
// (masks, distances, pieces, delays) is worked out once when the motion is made; its `draw(p, t, tint)` only looks it up.
//
// Rules every motion keeps:
//  - The wind blows toward +x. What moves is laid over its lee side (to its right); nothing is pulled away from the wind's
//    side of a mass, so no hole opens.
//  - Foliage is a place, not only a colour: a leaf colour counts as foliage where most of what is round it is leaf
//    colour too, so moss and ivy on bark stay with the wood.
//  - Wood does not ripple. Wood that does not move by itself (a trunk, a thick limb) is never written over by leaves or
//    strands; it only goes with the whole plant's lean.
//  - A piece moves whole: a lit leaf, a clump, a flower head, a leaflet, a floating leaf.
//  - A row lean cuts every leaf it crosses: on a bush or a crown, lean by whole pieces (`push`), not by rows.
//
// Units: lengths in art pixels, times and lags in seconds. A lag makes a thing answer the wind later (a tip after its
// base, a lower tier after the top). Every motion takes `ppm` (the asset's art pixels per metre) and `at` (where it stands
// in the scene along the wind, in metres): a gust reaches a place `x / speed` seconds after the place at 0, so the trees of
// one scene, given the same `wind`, take the same gust one after another.
import { at as pixel, cut, heal, clamp } from "./core.mjs";

const TAU = Math.PI * 2, FPS = 12;
const lumOf = (c) => (0.3 * (c >> 16) + 0.55 * ((c >> 8) & 255) + 0.15 * (c & 255)) / 255;
/** A fixed value in 0..1 for whole numbers: which piece is loose, which trembles now. */
const hash = (x, y, s = 1) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** The scene's wind, a loop of `T` seconds (a whole number of 12 fps steps).
 *  `breeze`  0..1: the steady wind between gusts. 0 is calm; everything that answers the wind is at rest there.
 *  `gusts`   [[centre, strength], ...]: each gust's peak as a share of the loop (0..1) and its strength (0..1).
 *  `rise`, `fall`  how long a gust takes to come and to go, as shares of the loop: quick rise, slow fall.
 *  `speed`   m/s: how fast a gust crosses the scene toward +x.
 *  Returns { T, N, speed, step(t), level(t, late), gust(t, late), L, G }: `level` is breeze plus gusts (0..1) at time t for
 *  a place the wind reaches `late` seconds later; `gust` is the gusts alone (0 between them), for what only a gust moves.
 *  `L[s]` and `G[s]` are the same for each of the N steps of the loop, which is what the motions read. Give one `wind` to
 *  every asset of a scene: the same T and gusts keep a forest in step. */
export function wind({ T = 8, breeze = 0.3, gusts = [[0.2, 1], [0.62, 0.7]], rise = 0.06, fall = 0.2, speed = 3 } = {}) {
  const N = Math.round(T * FPS);
  const bump = (u) => {
    let e = 0;
    for (const [c, s] of gusts) {
      const d = ((u - c + 1.5) % 1) - 0.5;
      const b = d < -rise || d >= fall ? 0 : d < 0 ? 0.5 - 0.5 * Math.cos((Math.PI * (d + rise)) / rise) : 0.5 + 0.5 * Math.cos((Math.PI * d) / fall);
      e = Math.max(e, s * b);
    }
    return e;
  };
  const G = Float32Array.from({ length: N }, (_, s) => bump(s / N)), L = G.map((g) => breeze + (1 - breeze) * g);
  const step = (t) => ((Math.floor(t * FPS + 1e-6) % N) + N) % N;
  const look = (A, t, late) => A[(((step(t) - Math.round(late * FPS)) % N) + N) % N];
  return { T, N, speed, L, G, step, level: (t, late = 0) => look(L, t, late), gust: (t, late = 0) => look(G, t, late) };
}

// ---- what the motions share, all worked out at set-up ----

/** The x a plant stands on: the middle of what is painted in its lowest tenth. */
const footOf = (S) => {
  let sx = 0, n = 0;
  for (let y = Math.floor(S.h * 0.9); y < S.h; y++) for (let x = 0; x < S.w; x++) if (S.idx[y * S.w + x] >= 0) { sx += x; n++; }
  return S.x0 + (n ? sx / n : S.w / 2);
};

/** Chamfer distance from every painted pixel to the air, in px. */
function airDist(w, h, on) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = on(i) ? 1e6 : 0;
  const g = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], g(x - 1, y) + 1, g(x, y - 1) + 1, g(x - 1, y - 1) + 1.4, g(x + 1, y - 1) + 1.4); }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], g(x + 1, y) + 1, g(x, y + 1) + 1, g(x + 1, y + 1) + 1.4, g(x - 1, y + 1) + 1.4); }
  return d;
}

/** 1 where `is(i)` holds on a painted pixel and at least `min` of the painted pixels within `r` pass `is` too. */
function byPlace(w, h, idx, is, r, min) {
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (idx[i] < 0 || !is(i)) continue;
    let c = 0, k = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const j = Y * w + X; if (idx[j] < 0) continue; k++; if (is(j)) c++;
    }
    m[i] = c >= min * k ? 1 : 0;
  }
  return m;
}

/** 4-connected patches of `on(i)`, as lists of indices. */
function patches(w, h, on) {
  const seen = new Uint8Array(w * h), out = [];
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !on(s)) continue;
    const comp = [s]; seen[s] = 1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && on(j)) { seen[j] = 1; comp.push(j); }
    }
    out.push(comp);
  }
  return out;
}

/** Pieces that move whole: each patch of `seed` is one piece, split where it is larger than `size` px across by the
 *  nearest of jittered points (one per `size` cell), so a big lit mass becomes leaves of about that size. With `grow`, the
 *  pixels of `grow` that are not seed (the dark under and between leaves) join the nearest piece, walking over `grow`
 *  only: the line between a piece that moved and one that did not then runs along the dark, never through a leaf.
 *  `place(i)` is the point a pixel is split by: give the middle of a smaller piece it must not be cut from.
 *  Returns { id: piece of each pixel or -1, list: [{ x, y, n }] } with x, y the mean place, local to the part. */
function pieces(w, h, seed, size, grow, salt = 1, place = null) {
  const id = new Int32Array(w * h).fill(-1), list = [];
  for (const comp of patches(w, h, seed)) {
    const big = comp.length > size * size * 1.5, keys = new Map();
    for (const i of comp) {
      const p = place?.(i), x = p ? p[0] : i % w, y = p ? p[1] : (i - (i % w)) / w;
      let key = 0;
      if (big) {
        const gx = Math.floor(x / size), gy = Math.floor(y / size);
        let best = 1e9;
        for (let cy = gy - 1; cy <= gy + 1; cy++) for (let cx = gx - 1; cx <= gx + 1; cx++) {
          const d = ((cx + hash(cx, cy, salt)) * size - x) ** 2 + ((cy + hash(cx, cy, salt + 1)) * size - y) ** 2;
          if (d < best) { best = d; key = (cy + 1000) * 4096 + cx + 1000; }
        }
      }
      if (!keys.has(key)) { keys.set(key, list.length); list.push({ x: 0, y: 0, n: 0 }); }
      const k = keys.get(key), pc = list[k];
      id[i] = k; pc.x += i % w; pc.y += (i - (i % w)) / w; pc.n++;
    }
  }
  for (const pc of list) { pc.x /= pc.n; pc.y /= pc.n; }
  if (grow) {
    const q = [];
    for (let i = 0; i < w * h; i++) if (id[i] >= 0) q.push(i);
    for (let a = 0; a < q.length; a++) {
      const i = q[a], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && id[j] < 0 && grow(j)) { id[j] = id[i]; q.push(j); }
    }
    for (const comp of patches(w, h, (i) => grow(i) && id[i] < 0)) {  // dark patches no lit leaf reaches: a piece each
      const k = list.length; let sx = 0, sy = 0;
      for (const i of comp) { id[i] = k; sx += i % w; sy += (i / w) | 0; }
      list.push({ x: sx / comp.length, y: sy / comp.length, n: comp.length });
    }
  }
  return { id, list };
}

const steps = (s) => Math.round(s * FPS);
const lv = (A, N, s, k) => A[(((s - k) % N) + N) % N];

// ---- a plant that stands on its foot ----

/** A plant that stands on its foot and moves as one body: a tree, a conifer, a dead tree, a willow, a bush, a shrub.
 *  `S` is the whole drawing as one part; `W` the scene's `wind`. Returns `draw(p, t, tint)`, with the masks it found on it
 *  (`foliage`, `wood`, `strands`, `twigs`, `leaves`, `lit`: one value per pixel of S; `lean`: each row's lean in the
 *  last frame drawn) for a look at what moves.
 *
 *  What is what (the rest is drawn as it is, and only leans):
 *  `leaf`     palette indices of the foliage (from `pick`). A leaf colour counts only where at least `shareMin` (0.55)
 *             of the painted pixels within `share` px (3) are leaf colour too, and only above row `crown`.
 *  `wood`     palette indices of the bark; `fill` px (0): a pixel held between wood within that, left and right or above
 *             and below, is wood too (a trunk painted with a few cool greys among its browns stays one thing). Wood that
 *             does not move by itself (not a bough, twig or dipping limb) is never covered by what moves.
 *  `solid(x, y, v)`  true for a pixel that is wood whatever its colour (a trunk's column below the crown, white bark).
 *  `keep`     [[x0, y0, x1, y1], ...]: boxes where no leaf is foliage (ivy on a trunk).
 *
 *  How it moves; leave out what the species does not do:
 *  `lean`     px at the top: the whole plant leans from its foot, rows by whole pixels, `bend` (1.5) how the bend grows
 *             up the plant (1 a stiff mast that pivots at its foot, 2 a trunk that bends only near its top), `leanLag`
 *             s the top trails the foot. One pixel for a tree of about 100 px; never on a bush (it cuts leaves).
 *  `push`     { px: 1, size: 12, on: 0.5, from: 0, climb: 0, jitter: 0.17 }: the foliage, cut into whole pieces of about
 *             `size` px along its dark gaps, is laid `px` px downwind over its lee side while the wind at the piece is
 *             over `on`. Only pieces higher than `from` (share of the height) move; `climb` s makes the top ones later;
 *             `jitter` s of chance per piece. The way a light crown or a bush leans in a gust, leaf by leaf.
 *  `boughs`   { lag: 0.17, axis: foot x, r0: 40, r1: 80 }: wood inside the leaves, farther than r0..r1 px from the
 *             trunk's axis, goes a pixel with the crown in a gust, `lag` s late. The trunk stays.
 *  `twigs`    { px: 1, thin: 2, reach: 3, tip: 3, full: tip, lag: 0, along: 0.03 }: thin wood out in the air (nothing
 *             within `reach` px is more than `thin` px from the air) moves on its own `px` px in a gust, and the sky shows
 *             where it was. The base of a twig is held: `tip` px from the joint it starts to move, fully at `full` px;
 *             `along` s per px makes the outer end later. A bare tree.
 *  `tiers`    { from: 0.45, min: 0.04, lagY: 0.6, lagX: 0.25, on: 0.6, limbs: false }: the outer part of every row (beyond
 *             `from` of the half width from the trunk's own line, above `min` of the height) dips one pixel while the
 *             wind there is over `on`: `lagY` s from the top to the foot, `lagX` s from the inner to the outer end, so a
 *             gust runs down a spruce's tiers, top first, tips last. `limbs`: the wood in the outer part dips too. The
 *             bough's top edge moves down with it, so it is a move, not a stretch. Leaves dip whole (pieces of about
 *             `size` px, as `push` cuts them; 8 when there is no push): a leaf takes the lateness of its middle.
 *  `hang`     { set: leaf, from: 0, gap: 2, px: 2, len: 8, lag: 0, stir: 0, turns: 3 }: strands that hang (willow curtains,
 *             lichen beards, a birch's drooping sprays) slide toward +x by how far they hang below where they start, `px`
 *             px at `len` px of hang (up to 1.4 times that further down), `lag` s later there than at the start. A strand
 *             starts at a `set` colour below row `from`, never on wood, and goes on down through any shade while a `set`
 *             colour comes again within `gap` rows, so a beard slides whole. `stir` 0..1 keeps them swinging in the lull,
 *             `turns` times a loop. Where the slide steps by a pixel the strand stretches one pixel instead of breaking.
 *             Where it moves off the sky, the sky shows; off leaves or wood, it keeps its place. Keep `lag` under a
 *             quarter of a swing or the rows zigzag.
 *  `shimmer`  { lit, mode: "wave", px: 1, size: 5, outer: Infinity, amount: 0.3, waves: 3, length: 40, band: 0, rate: 2,
 *             jitter: 0.17 }: lit leaves (`lit`, default `leaf`) flick `px` px downwind over the dark ones, each painted
 *             leaf or cluster whole (a patch of lit foliage, split where it is larger than `size` px). "wave": a wave of
 *             `length` px crossing the crown `waves` times a loop picks them, `band` px rows ripple one after another;
 *             "tremble": each flickers by itself every `rate` steps and never stops (an aspen, a birch). `outer` px: only
 *             near the crown's edge (an old oak). `amount`: the share of pieces that flick at the height of a gust.
 *  `ppm`, `at`  see the units at the top of this file; delays across the plant are measured from its foot. */
export function plant(S, W, o = {}) {
  const { leaf = new Set(), wood = new Set(), solid, keep = [], crown = S.y0 + S.h, share = 3, shareMin = 0.55, fill = 0,
    lean = 0, bend = 1.5, leanLag = 0, ppm = 50, at = 0 } = o;
  const { w, h, idx, x0, y0 } = S, n = w * h, cr = Math.min(h, crown - y0), N = W.N, L = W.L;
  const foot = footOf(S), late = (x) => (at + (x0 + x - foot) / ppm) / W.speed;
  const painted = (i) => idx[i] >= 0;

  // wood: by colour, held between wood, and solid whatever its colour
  const WOOD = new Uint8Array(n), SOLID = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (painted(i)) {
    const x = i % w, y = (i - x) / w;
    if (solid && solid(x0 + x, y0 + y, idx[i])) SOLID[i] = WOOD[i] = 1;
    else if (wood.has(idx[i])) WOOD[i] = 1;
  }
  if (fill) {
    const W0 = WOOD.slice(), wd = (x, y) => x >= 0 && y >= 0 && x < w && y < h && W0[y * w + x] === 1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!painted(i) || W0[i]) continue;
      let l = 0, r = 0, u = 0, d = 0;
      for (let k = 1; k <= fill; k++) { l ||= wd(x - k, y); r ||= wd(x + k, y); u ||= wd(x, y - k); d ||= wd(x, y + k); }
      if ((l && r) || (u && d)) WOOD[i] = 1;
    }
  }
  // foliage: leaf colour in a place that is mostly leaf colour, above the crown's lowest row, not wood, not kept
  const FOL = byPlace(w, h, idx, (i) => leaf.has(idx[i]), share, shareMin);
  for (let i = 0; i < n; i++) if (FOL[i] && (WOOD[i] || Math.floor(i / w) >= cr)) FOL[i] = 0;
  for (const [a, b, c, d] of keep) for (let y = Math.max(0, b - y0); y <= Math.min(h - 1, d - y0); y++) for (let x = Math.max(0, a - x0); x <= Math.min(w - 1, c - x0); x++) FOL[y * w + x] = 0;
  const D = airDist(w, h, painted);

  // lean: one value per row, from the foot
  const leanK = new Float32Array(h), leanS = new Int32Array(h), row = new Int32Array(h);
  for (let y = 0; y < h; y++) { const k = clamp((h - 1 - y) / h); leanK[y] = lean * k ** bend; leanS[y] = steps(late(foot - x0) + leanLag * k); }

  // strands that hang: how far each pixel hangs below where its strand starts
  const hang = o.hang && { set: leaf, from: 0, gap: 2, px: 2, len: 8, lag: 0, stir: 0, turns: 3, ...o.hang };
  let RUN = null, SL = null, slideMax = 0;
  if (hang) {
    RUN = new Uint16Array(n);
    const hg = (x, y) => { const i = y * w + x; return painted(i) && hang.set.has(idx[i]) && !SOLID[i] && y0 + y >= hang.from; };
    for (let x = 0; x < w; x++) {
      let r = 0;
      for (let y = 0; y < h; y++) {
        const i = y * w + x;
        if (hg(x, y) && (r > 0 || !WOOD[i])) r++;  // a strand never starts on wood (the lit side of a trunk)
        else if (r > 0 && painted(i) && !SOLID[i] && [1, 2, 3].slice(0, hang.gap).some((k) => y + k < h && hg(x, y + k))) r++;
        else r = 0;
        RUN[i] = r;
      }
    }
    for (let i = 0; i < n; i++) if (RUN[i]) WOOD[i] = 0;  // a warm shade inside a beard is the beard's
    slideMax = Math.ceil(hang.px * 1.4 ** 1.3);
    let top = 0; for (let i = 0; i < n; i++) top = Math.max(top, RUN[i]);
    SL = new Int8Array(top + 1);
    hang.k0 = steps(late(foot - x0)); hang.kr = Float32Array.from({ length: top + 1 }, (_, r) => steps((hang.lag * r) / hang.len));
  }

  // boughs: wood inside the leaves, weighted by its distance from the trunk's axis
  const boughs = o.boughs && { lag: 0.17, axis: foot, r0: 40, r1: 80, ...o.boughs };
  const BW = new Float32Array(n);
  if (boughs) for (let y = 0; y < cr; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!WOOD[i] || SOLID[i]) continue;
    let f = 0, k = 0;  // only a bough inside the leaves: bare wood against the sky would only grow fat on its lee side
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !painted(Y * w + X)) continue;
      k++; f += FOL[Y * w + X];
    }
    if (f >= 0.35 * k) BW[i] = clamp((Math.abs(x0 + x - boughs.axis) - boughs.r0) / Math.max(1, boughs.r1 - boughs.r0));
  }

  // twigs: thin wood out in the air, and how far along it each pixel is from the thicker wood it grows on
  const twigs = o.twigs && { px: 1, thin: 2, reach: 3, tip: 3, lag: 0, along: 0.03, ...o.twigs };
  let TWI = null, TWW = null, TWK = null;
  const TW = new Uint8Array(n), TON = new Uint8Array(n);
  if (twigs) {
    twigs.full ??= twigs.tip;
    const r = twigs.reach, cand = new Uint8Array(n);
    for (let y = 0; y < cr; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!painted(i) || FOL[i] || SOLID[i] || (hang && RUN[i])) continue;
      let m = 0;
      for (let dy = -r; dy <= r && m <= twigs.thin + 0.6; dy++) for (let dx = -r; dx <= r; dx++) {
        const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && dx * dx + dy * dy <= r * r) m = Math.max(m, D[Y * w + X]);
      }
      if (m <= twigs.thin + 0.6) cand[i] = 1;
    }
    const geo = new Int32Array(n).fill(-1), q = [];  // walk along the twig from where it leaves thicker wood or the leaves
    for (let i = 0; i < n; i++) {
      if (!cand[i]) continue;
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1 && geo[i] < 0; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X; if (painted(j) && !cand[j]) { geo[i] = 0; q.push(i); break; }
      }
    }
    for (let a = 0; a < q.length; a++) {
      const i = q[a], x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X; if (cand[j] && geo[j] < 0) { geo[j] = geo[i] + 1; q.push(j); }
      }
    }
    const list = [];
    for (let i = 0; i < n; i++) {
      if (!cand[i]) continue;
      const d = geo[i] < 0 ? twigs.full : geo[i], wgt = clamp((d - twigs.tip + 1) / Math.max(1, twigs.full - twigs.tip + 1));
      if (wgt > 0) { TW[i] = 1; list.push([i, wgt, steps(late(i % w) + twigs.lag + twigs.along * d)]); }
    }
    TWI = Int32Array.from(list, (v) => v[0]); TWW = Float32Array.from(list, (v) => v[1]); TWK = Int32Array.from(list, (v) => v[2]);
  }

  // tiers: the trunk's own centre line, followed up from the foot, and the half width of each row about it
  const tiers = o.tiers && { from: 0.45, min: 0.04, lagY: 0.6, lagX: 0.25, on: 0.6, limbs: false, ...o.tiers };
  const NO = -(1 << 30), TK = new Int32Array(n).fill(NO);
  if (tiers) {
    const tc = new Float32Array(h), half = new Float32Array(h);
    let c = foot - x0;
    for (let y = h - 1; y >= 0; y--) {
      let best = null;
      for (let x = 0; x < w; x++) {
        if (!WOOD[y * w + x] || (x > 0 && WOOD[y * w + x - 1])) continue;
        let e = x; while (e + 1 < w && WOOD[y * w + e + 1]) e++;
        const m = (x + e) / 2;
        if (e - x >= 1 && Math.abs(m - c) <= 3 && (best === null || Math.abs(m - c) < Math.abs(best - c))) best = m;
      }
      if (best !== null) c = best;
      tc[y] = c;
    }
    for (let y = 0; y < h; y++) { let m = 1; for (let x = 0; x < w; x++) if (painted(y * w + x)) m = Math.max(m, Math.abs(x - tc[y])); half[y] = m; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const up = (h - 1 - y) / h, tip = Math.abs(x - tc[y]) / half[y];
      if (tip > tiers.from && up > tiers.min) TK[y * w + x] = steps(late(x) + tiers.lagY * (1 - up) + tiers.lagX * clamp((tip - tiers.from) / (1 - tiers.from)));
    }
  }

  // shimmer pieces: patches of lit foliage
  const sh = o.shimmer && { lit: leaf, mode: "wave", px: 1, size: 5, outer: Infinity, amount: 0.3, waves: 3, length: 40, band: 0, rate: 2, jitter: 0.17, ...o.shimmer };
  let SID = null, SON = null, SP = null, SL0 = [];
  if (sh) {
    const P = pieces(w, h, (i) => FOL[i] && sh.lit.has(idx[i]), sh.size, null, 1);
    SID = P.id; SON = new Uint8Array(P.list.length); SL0 = P.list;
    const near = new Float32Array(P.list.length);
    for (let i = 0; i < n; i++) if (SID[i] >= 0) near[SID[i]] += sh.outer === Infinity ? 1 : clamp(1 - (D[i] - sh.outer) / (sh.outer * 0.6));
    SP = P.list.map((pc, j) => ({ near: near[j] / pc.n, grain: hash(Math.round(pc.x), Math.round(pc.y), 3), seed: j,
      k: steps(late(pc.x) + sh.jitter * hash(j, 4, 4)), ph: (pc.x + 0.35 * pc.y) / sh.length - (sh.band ? Math.floor(pc.y / sh.band) * 0.37 : 0) }));
  }

  // the foliage as whole leaves and clumps, cut along the dark between them and never through a lit leaf: what push lays
  // downwind and what a tier dips
  const push = o.push && { px: 1, size: 12, on: 0.5, from: 0, climb: 0, jitter: 0.17, ...o.push };
  let PID = null, PK = null, PON = null, LP = null;
  if (push || tiers) {
    const lums = []; for (let i = 0; i < n; i++) if (FOL[i]) lums.push(lumOf(S.pal[idx[i]]));
    lums.sort((a, b) => a - b);
    const mid = lums[lums.length >> 1] ?? 0, litAt = (i) => (SID && SID[i] >= 0 ? [SL0[SID[i]].x, SL0[SID[i]].y] : null);
    LP = pieces(w, h, (i) => FOL[i] && (lumOf(S.pal[idx[i]]) >= mid || (SID && SID[i] >= 0)), push?.size ?? tiers.size ?? 8, (i) => FOL[i] === 1, 7, litAt);
  }
  if (push) {
    PID = LP.id; PON = new Uint8Array(LP.list.length);
    PK = Int32Array.from(LP.list, (pc, j) => {
      const up = (h - 1 - pc.y) / h;
      return up < push.from ? -1e6 : steps(late(pc.x) + push.climb * clamp((up - push.from) / Math.max(0.01, 1 - push.from)) + push.jitter * hash(j, 4, 7));
    });
  }
  // a tier dips by whole leaves: a leaf takes the lateness of its middle, and dips or not with it
  let TKS = null, tk0 = 0, TT = null;
  if (tiers) {
    TKS = Int32Array.from(TK, (k, i) => {
      if (idx[i] < 0 || (WOOD[i] && !tiers.limbs)) return NO;
      const pc = FOL[i] && LP.id[i] >= 0 ? LP.list[LP.id[i]] : null;
      return pc ? TK[Math.round(pc.y) * w + Math.round(pc.x)] : k;
    });
    let hi = NO; tk0 = -NO;
    for (const k of TKS) if (k !== NO) { tk0 = Math.min(tk0, k); hi = Math.max(hi, k); }
    TT = new Uint8Array(Math.max(0, hi - tk0 + 1));
    for (let i = 0; i < n; i++) TKS[i] = TKS[i] === NO ? -1 : TKS[i] - tk0;  // an index into TT, -1 for none
  }

  // wood that does not move by itself: nothing is laid over it
  const STILL = Uint8Array.from(WOOD, (v, i) => (v && !TW[i] && !(BW[i] > 0) ? 1 : 0));
  const GHOST = Uint8Array.from(idx, (v, i) => (v >= 0 && !TW[i] && !(RUN && RUN[i]) ? 1 : 0));  // leaves keep their windward edge; twigs and strands leave the sky
  const pad = 2 + Math.ceil(lean + (push?.px ?? 0) + (boughs ? 1 : 0) + (twigs?.px ?? 0) + slideMax + (sh?.px ?? 0));
  const tierOn = tiers?.on, ppx = push?.px ?? 0, tpx = twigs?.px ?? 0, spx = sh?.px ?? 0, out = [0, 0];
  const W2 = w + 2 * pad, MAP = new Int32Array((h + 1) * W2), DX = new Int16Array(n), DY = new Uint8Array(n);
  let bthr = Infinity;

  // Each source pixel's own offset this frame, the sum of what moves it: a piece has one offset, so it moves whole.
  const offsets = () => {
    for (let i = 0; i < n; i++) {
      DY[i] = tiers && TKS[i] >= 0 && TT[TKS[i]] ? 1 : 0;
      if (idx[i] < 0 || STILL[i]) { DX[i] = 0; continue; }
      let d = 0;
      if (FOL[i]) { if (ppx && PON[PID[i]]) d += ppx; if (spx && SID[i] >= 0 && SON[SID[i]]) d += spx; }
      else if (BW[i] >= bthr) d = 1;
      if (tpx && TON[i]) d += tpx;
      if (RUN && RUN[i]) d += SL[RUN[i]];
      DX[i] = d;
    }
  };
  // The rows laid down from their sources. Inside a run of paint a pixel covers the gap back to where its left neighbour
  // landed: a run stretches and never tears, and one that moves less is covered by one that moves more. Where air is on its
  // wind side, a leaf keeps its old place too (laid over its lee side); a twig or a strand leaves the sky. A strand also
  // covers where the strand pixel above it slid to, so a thin strand stays joined where its slide steps. What dips comes
  // down a row and lies on what is under it; against the sky the bough's top edge comes down with it, under paint that
  // stays it keeps its top row. Still wood goes on top.
  const lay = () => {
    MAP.fill(-1);
    for (const dip of [0, 1]) for (let y = 0; y < h; y++) {
      const r = y * w, m = (y + dip) * W2 + pad;
      let prev = -1e9;
      for (let x = 0; x < w; x++) {
        const i = r + x; if (idx[i] < 0 || DY[i] !== dip) { prev = -1e9; continue; }
        const d = DX[i], land = x + d;
        if (STILL[i] && !dip) { prev = land; continue; }
        const lo = prev > -1e9 ? prev + 1 : d && GHOST[i] ? x : land;
        for (let X = lo; X <= land; X++) MAP[m + X] = i;
        if (RUN && RUN[i] && y > 0 && RUN[i - w] && DY[i - w] === dip) for (let X = x + DX[i - w]; X < land; X++) if (MAP[m + X] < 0) MAP[m + X] = i;
        if (dip && GHOST[i] && y > 0 && idx[i - w] >= 0 && !DY[i - w] && MAP[m - W2 + land] < 0) MAP[m - W2 + land] = i;  // under paint that stays, a dipping leaf keeps its top row: no slit opens
        prev = land;
      }
    }
    for (let i = 0; i < n; i++) if (STILL[i] && !DY[i]) MAP[((i / w) | 0) * W2 + pad + (i % w)] = i;
  };

  const draw = (p, t, tint) => {
    const s = W.step(t);
    for (let y = 0; y < h; y++) row[y] = Math.round(leanK[y] * lv(L, N, s, leanS[y]));
    if (tiers) for (let k = 0; k < TT.length; k++) TT[k] = lv(L, N, s, k + tk0) > tierOn ? 1 : 0;
    if (push) for (let j = 0; j < PK.length; j++) PON[j] = PK[j] > -1e6 && lv(L, N, s, PK[j]) >= push.on ? 1 : 0;
    if (boughs) { const db = lv(L, N, s, steps(late(foot - x0) + boughs.lag)); bthr = db > 0 ? 0.5 / db : Infinity; }
    if (twigs) for (let q = 0; q < TWI.length; q++) TON[TWI[q]] = TWW[q] * lv(L, N, s, TWK[q]) >= 0.5 ? 1 : 0;
    if (hang) for (let r = 0; r < SL.length; r++) {
      const k = hang.k0 + hang.kr[r], swing = lv(L, N, s, k) * (1 - hang.stir + hang.stir * (0.5 + 0.5 * Math.sin((TAU * hang.turns * (s - k)) / N)));
      SL[r] = Math.round(hang.px * Math.min(1.4, r / hang.len) ** 1.3 * swing);
    }
    if (sh) for (let j = 0; j < SP.length; j++) {
      const pc = SP[j], Lj = lv(L, N, s, pc.k);
      if (sh.mode === "tremble") SON[j] = hash(pc.seed, 5, Math.floor(s / sh.rate) + 11) < sh.amount * (0.35 + 0.65 * Lj) * pc.near ? 1 : 0;
      else SON[j] = (0.55 * (0.5 + 0.5 * Math.sin(TAU * ((sh.waves * s) / N - pc.ph))) + 0.45 * pc.grain) * pc.near > 1 - sh.amount * Lj ? 1 : 0;
    }
    offsets(); lay();
    p.warp(S, (X, Y) => {
      const y = Y - y0; if (y < 0 || y >= h) return null;
      const x = X - x0 - row[y]; if (x < -pad || x >= w + pad) return null;
      const i = MAP[y * W2 + x + pad]; if (i < 0) return null;
      out[0] = (i % w) + x0; out[1] = ((i / w) | 0) + y0; return out;
    }, tint, pad);
  };
  return Object.assign(draw, { foliage: FOL, wood: STILL, strands: RUN, twigs: TW, pushed: PID, leaves: LP?.id ?? null, lit: SID, lean: row });
}

// ---- grass, flowers, thin shoots ----

/** Low plants whose stems move apart from each other: grass, wild flowers, the thin outer shoots of a stiff thicket.
 *  Each stem bends toward +x as a crest of air crosses the clump, by `px` px at full height in a full gust. Returns
 *  `draw(p, t, tint)`.
 *  `soil`     rows at the foot that never move (the clump of earth). `curve` (1.3): how the bend grows up the stems.
 *  `waves`, `len`, `lenY`  the crests: `waves` a loop, `len` px apart along x (and `lenY` along y), so they run toward
 *             +x and a clump never moves as one card.
 *  `stiff`, `stiffK`  palette indices of stiffer stems (ferns among grass) that bend `stiffK` (0.7) as much.
 *  `shoots`   { reach: 4, thin: 0.5 }: only what stands thin in the air moves (the share of painted pixels within
 *             `reach` px under `thin`): a thicket whose dense tangle stays. The bend then does not grow with height.
 *  `heads`    { set, min: 6, px: 1.3, dip: 1, fall: 6 }: flower heads (patches of `set` colours, with their dark centre,
 *             at least `min` px) nod `px` px further downwind and dip `dip` px at the deepest of their nod, each a little
 *             out of step with its neighbour; the nod fades down the stem over `fall` px. A head moves whole.
 *  `ppm`, `at`  see the top of this file. `.head` on the returned draw: the head each pixel belongs to, or -1. */
export function herbs(S, W, o = {}) {
  const { px = 2, soil = 0, curve = 1.3, waves = 3, len = 64, lenY = 300, stiff, stiffK = 0.7, shoots, ppm = 50, at = 0 } = o;
  const { w, h, idx, x0, y0 } = S, n = w * h, N = W.N, L = W.L, foot = h - 1, fx = footOf(S) - x0;
  const late = (x) => (at + (x - fx) / ppm) / W.speed;
  const heads = o.heads && { min: 6, px: 1.3, dip: 1, fall: 6, ...o.heads };
  // the free weight of every pixel
  const WT = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, up = clamp((foot - soil - y) / (h - soil));
    WT[i] = (shoots ? 1 : up ** curve) * (stiff && stiff.has(idx[i]) ? stiffK : 1);
  }
  if (shoots) {
    const { reach = 4, thin = 0.5 } = shoots, free = new Float32Array(n);
    let disc = 0; for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (dx * dx + dy * dy <= reach * reach) disc++;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (idx[i] < 0) continue;
      let a = 0;
      for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) if (dx * dx + dy * dy <= reach * reach && pixel(S, x0 + x + dx, y0 + y + dy) >= 0) a++;
      free[i] = clamp((thin - a / disc) / 0.2) * clamp((foot - soil - y) / (h * 0.3));
    }
    let f = free;  // eased over 2 px, twice, so a shoot bends along its length and not in steps
    for (let k = 0; k < 2; k++) {
      const g = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (idx[y * w + x] < 0) continue;
        let s = 0, c = 0;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h && idx[Y * w + X] >= 0) { s += f[Y * w + X]; c++; } }
        g[y * w + x] = s / c;
      }
      f = g;
    }
    for (let i = 0; i < n; i++) WT[i] *= f[i];
  }
  // heads: the patches of head colour grown by one pixel into their dark centre; every pixel near a head takes its nod
  const own = new Int32Array(n).fill(-1), HW = new Float32Array(n), Q = Int32Array.from({ length: n }, (_, i) => i), H = [];
  if (heads) {
    const isH = (x, y) => x >= 0 && y >= 0 && x < w && y < h && idx[y * w + x] >= 0 && heads.set.has(idx[y * w + x]);
    const near = new Uint8Array(n);
    for (let y = 0; y < foot - soil - heads.fall; y++) for (let x = 0; x < w; x++) {
      if (idx[y * w + x] < 0) continue;
      for (let dy = -1; dy <= 1 && !near[y * w + x]; dy++) for (let dx = -1; dx <= 1; dx++) if (isH(x + dx, y + dy)) { near[y * w + x] = 1; break; }
    }
    for (const c of patches(w, h, (i) => near[i] === 1)) {
      if (c.length < heads.min) continue;
      const cx = c.reduce((s, i) => s + (i % w), 0) / c.length, cy = c.reduce((s, i) => s + ((i / w) | 0), 0) / c.length;
      H.push({ cx, cy, r: Math.sqrt(c.length / Math.PI), ph: (H.length * 0.618034) % 1, q: Math.round(cy) * w + Math.round(cx), k: steps(late(cx)), nod: 0 });
    }
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i - x) / w;
      let best = -1, bd = 1e9;
      H.forEach((hd, k) => { const d = Math.max(0, Math.hypot(x - hd.cx, y - hd.cy) - hd.r); if (d < bd) { bd = d; best = k; } });
      own[i] = best; HW[i] = best < 0 ? 0 : clamp(1 - bd / heads.fall);
      if (HW[i] >= 1) Q[i] = H[best].q;  // a head asks the wind once, at its centre, so it moves whole
    }
  }
  const SA = new Float32Array(n), CA = new Float32Array(n), KC = Int32Array.from({ length: w }, (_, x) => steps(late(x)));
  for (let i = 0; i < n; i++) { const x = i % w, y = (i - x) / w, a = TAU * (x / len + y / lenY); SA[i] = Math.sin(a); CA[i] = Math.cos(a); }
  const LC = new Float32Array(w), pad = 2 + Math.ceil(px + (heads ? heads.px + heads.dip : 0)), out = [0, 0];
  const W2 = w + 2 * pad, MAP = new Int32Array(W2 * (h + 2 * pad)), DX = new Int8Array(n), DY = new Int8Array(n);
  const draw = (p, t, tint) => {
    const s = W.step(t), c = (TAU * waves * s) / N, sc = Math.sin(c), cc = Math.cos(c);
    for (let x = 0; x < w; x++) LC[x] = lv(L, N, s, KC[x]);
    for (const hd of H) hd.nod = (0.5 + 0.5 * Math.sin(c - (TAU * hd.cx) / len - TAU * 0.3 * hd.ph)) * lv(L, N, s, hd.k);
    for (let i = 0; i < n; i++) {  // each source pixel's own offset: a head takes its centre's, so it moves whole
      if (idx[i] < 0) continue;
      const q = Q[i], crest = 0.5 + 0.5 * (sc * CA[q] - cc * SA[q]);  // sin(c - a): the crest moves toward +x
      let dx = px * WT[q] * crest * LC[q % w], dy = 0;
      if (heads && own[i] >= 0) {
        const hd = H[own[i]], k = WT[q];
        dx += heads.px * HW[i] * k * hd.nod;
        if (HW[i] > 0.6 && k > 0.25 && hd.nod > 0.72) dy = heads.dip;
      }
      DX[i] = Math.round(dx); DY[i] = dy;
    }
    // rows laid down from their sources: inside a run a pixel covers the gap back to where its left neighbour landed, so a
    // clump stretches and never tears; a stem that moves leaves the air behind it; dipped heads go on top
    MAP.fill(-1);
    for (const pass of [0, 1]) for (let y = 0; y < h; y++) {
      let prev = -1e9;
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (idx[i] < 0 || (DY[i] > 0) !== (pass === 1)) { prev = -1e9; continue; }
        const land = x + DX[i], m = (y + DY[i] + pad) * W2 + pad;
        for (let X = prev > -1e9 ? prev + 1 : land; X <= land; X++) MAP[m + X] = i;
        prev = land;
      }
    }
    p.warp(S, (X, Y) => {
      const k = (Y - y0 + pad) * W2 + X - x0 + pad, i = k >= 0 && k < MAP.length ? MAP[k] : -1;
      if (i < 0) return null;
      out[0] = (i % w) + x0; out[1] = ((i / w) | 0) + y0; return out;
    }, tint, pad);
  };
  return Object.assign(draw, { weight: WT, heads: H, head: Int32Array.from(own, (k, i) => (HW[i] >= 1 ? k : -1)) });
}

// ---- a cut part that hangs ----

/** A thing that hangs from a line and swings in the wind without turning: a rag, a banner, a cord. It is cut out of `L`
 *  at set-up (its paint inside `box`, with the dark ink line round it) and what it covered is healed; then each row slides
 *  toward +x by how far it hangs below its top, `px` px at the bottom, the bottom `lag` s after the top. Where the slide
 *  steps by a pixel the cloth stretches a pixel instead of breaking, so a thin diagonal tail stays joined.
 *  `box` [x0, y0, x1, y1]; `paint(r, g, b)` its colours; `inside(x, y)` to narrow the box; `ink` (0.2): luminance under
 *  which a touching pixel is its outline, `outline` (1) rows of it.
 *  `top`      the row it hangs from, or a function of x for a cloth hung from a slanting pole (then `bottom` is its length).
 *  `bottom`   its lowest row. `stir` 0..1 keeps it swinging in the lull, `turns` times a loop.
 *  `ppm`, `at`  see the top of this file. Returns `draw(p, t, tint)` with `.part` (the cut part, for its `relief`). Draw
 *  the rest of the drawing first. */
export function hanging(L, W, o) {
  const { box, paint, inside = () => true, ink = 0.2, outline = 1, top, bottom, px = 2, lag = 0.25, stir = 0, turns = 3, ppm = 50, at = 0 } = o;
  const set = new Set(L.pal.map((c, i) => (paint(c >> 16, (c >> 8) & 255, c & 255) ? i : -1)).filter((i) => i >= 0));
  const key = (x, y) => y * 8192 + x, on = new Set();
  let pts = [];
  for (let y = box[1]; y <= box[3]; y++) for (let x = box[0]; x <= box[2]; x++) if (set.has(pixel(L, x, y)) && inside(x, y)) { pts.push([x, y]); on.add(key(x, y)); }
  for (let r = 0; r < outline; r++) {
    const add = [];
    for (const [x, y] of pts) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const X = x + dx, Y = y + dy, v = pixel(L, X, Y);
      if (v >= 0 && !on.has(key(X, Y)) && lumOf(L.pal[v]) < ink && X >= box[0] - 1 && X <= box[2] + 1 && Y >= box[1] && Y <= box[3]) { on.add(key(X, Y)); add.push([X, Y]); }
    }
    pts = pts.concat(add);
  }
  const S = cut(L, pts);
  heal(L, pts, 6);
  const topAt = typeof top === "function" ? top : () => top, len = typeof top === "function" ? bottom : bottom - top;
  const R = Math.ceil(len) + 2, SL = new Int8Array(R + 1), K = Int32Array.from({ length: R + 1 }, (_, r) => steps(lag * clamp(r / len)));
  const k0 = steps((at + (S.x0 + S.w / 2) / ppm) / W.speed), N = W.N;
  const rowOf = (x, y) => clamp(Math.round(y - topAt(x)), 0, R), pad = Math.ceil(px) + 2, out = [0, 0];
  const draw = (p, t, tint) => {
    const s = W.step(t);
    for (let r = 0; r <= R; r++) {
      const k = k0 + K[r], swing = lv(W.L, N, s, k) * (1 - stir + stir * (0.5 + 0.5 * Math.sin((TAU * turns * (s - k)) / N)));
      SL[r] = Math.round(px * clamp(r / len) ** 1.3 * swing);
    }
    p.warp(S, (x, y) => { out[0] = x - SL[rowOf(x, y - 1)]; out[1] = y; return out; }, tint, pad);  // each row also where the row above sits
    p.warp(S, (x, y) => { out[0] = x - SL[rowOf(x, y)]; out[1] = y; return out; }, tint, pad);
  };
  return Object.assign(draw, { part: S });
}

// ---- flat things on the ground, seen from above ----

/** Things that lie on the ground, painted from above: low plants, flower heads and fern leaflets, a puddle with what
 *  floats on it. They do not lean from a foot: they slide one pixel along the ground toward +x and come back. In the
 *  breeze a thin ripple crosses now and then; a gust is a front that comes in from the left and lays tufts over (not all:
 *  `patch` of them at a full gust), which stay over while it lasts. Returns `draw(p, t, tint)` with `.parts`.
 *  `plants`   palette indices of what lies loose and slides pixel by pixel (leaves, clover), by place: a pixel counts
 *             where more than `share` (0.45) of what is within 1 px is a plant colour too, so a leaf's dark vein goes
 *             with it. Its edge ruffles.
 *  `heads`    palette indices of pieces that slide whole (flower heads with their centre, the lit leaflets of a frond):
 *             each patch of at least `headMin` (2) px asks the wind once, at its centre, and is never covered by what
 *             slides under it. `headShare` (0.4) is the same place rule as `share`; 0 takes the colour alone (a
 *             frond's dark gaps then keep its leaflets apart). A patch over `headMax` px slides pixel by pixel.
 *  `ripple`   { len: 40, waves: 3, thin: 0.93 }: the breeze's ripple, `len` px apart, `waves` a loop; higher `thin` is
 *             rarer. `slant` (0.35): the ripple and the gust fronts lean a little with y, so they do not read as ruler
 *             lines.
 *  `water`    { set, floats, waves: 30, crest: 5 }: the still water's colours and those of what floats on it. The pool
 *             is the largest patch of water; in it every patch of `floats` is cut out as a leaf that a gust pushes a
 *             pixel downwind whole, and a gust raises wavelets (crests `crest` px apart, `waves` a loop, one shade up the
 *             water's own colours) where it passes. `.parts` gives `{ ground, water, floats }` for their `relief`.
 *  `ppm`, `at`  see the top of this file; delays across the patch are measured from its middle. */
export function ground(L, W, o = {}) {
  const { plants = new Set(), share = 0.45, heads = new Set(), headShare = 0.4, headMin = 2, headMax = Infinity, slant = 0.35, patch = 0.65, ppm = 50, at = 0 } = o;
  const ripple = { len: 40, waves: 3, thin: 0.93, ...o.ripple };
  const { w, h, x0, y0 } = L, n = w * h, N = W.N, mid = x0 + w / 2;
  const v = (i) => L.idx[i];
  // the pool first: the floating leaves are cut out of L and the water under them filled
  const water = o.water && { waves: 30, crest: 5, ...o.water }, floats = [];
  let WP = null, up = null;
  if (water) {
    const isW = byPlace(w, h, L.idx, (i) => water.set.has(v(i)), 1, 0.5);
    const big = patches(w, h, (i) => isW[i] === 1).sort((a, b) => b.length - a.length)[0] ?? [];
    let m = new Uint8Array(n); for (const i of big) m[i] = 1;
    const grow = (src, all) => Uint8Array.from(src, (_, i) => {  // close the pool over gaps of up to 4 px
      const x = i % w, y = (i - x) / w; let any = 0, every = 1;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy, b = X >= 0 && Y >= 0 && X < w && Y < h ? src[Y * w + X] : 0; any |= b; every &= b; }
      return all ? every : any;
    });
    m = grow(grow(m, false), true);
    const outside = new Uint8Array(n), st = [];  // and fill what it encloses
    for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
    while (st.length) { const i = st.pop(); if (outside[i] || m[i]) continue; outside[i] = 1; const x = i % w; if (x > 0) st.push(i - 1); if (x < w - 1) st.push(i + 1); if (i >= w) st.push(i - w); if (i < n - w) st.push(i + w); }
    const pool = (i) => !outside[i] && v(i) >= 0;
    for (const c of patches(w, h, (i) => pool(i) && water.floats.has(v(i)))) {
      if (c.length < 2) continue;
      const pts = c.map((i) => [x0 + (i % w), y0 + ((i / w) | 0)]), part = cut(L, pts);
      floats.push({ part, k: steps((at + (pts.reduce((s, q) => s + q[0], 0) / pts.length - mid) / ppm) / W.speed) });
      let left = c;  // what lay under it: filled ring by ring from the paint round it, the darkest (what lies under is in shadow)
      while (left.length) {
        const fills = [], next = [];
        for (const i of left) {
          const x = i % w, nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < n && v(j) >= 0).map(v);
          if (nb.length) fills.push([i, nb.sort((a, b) => lumOf(L.pal[a]) - lumOf(L.pal[b]))[0]]); else next.push(i);
        }
        if (!fills.length) break;
        for (const [i, c2] of fills) L.idx[i] = c2;
        left = next;
      }
    }
    const pts = []; for (let i = 0; i < n; i++) if (pool(i)) pts.push([x0 + (i % w), y0 + ((i / w) | 0)]);
    WP = pts.length ? cut(L, pts) : null;
    const ramp = [...water.set].sort((a, b) => lumOf(L.pal[a]) - lumOf(L.pal[b]));
    up = new Map(ramp.map((c, k) => [c, ramp[Math.min(ramp.length - 1, k + 1)]]));
  }
  // what slides, and where each pixel asks the wind
  const MOV = byPlace(w, h, L.idx, (i) => plants.has(v(i)) || heads.has(v(i)), 1, share + 1e-6), TOP = new Uint8Array(n), QX = Float32Array.from({ length: n }, (_, i) => i % w), QY = Float32Array.from({ length: n }, (_, i) => (i / w) | 0);
  if (heads.size) {
    const isH = headShare ? byPlace(w, h, L.idx, (i) => heads.has(v(i)), 1, headShare + 1e-6) : Uint8Array.from(L.idx, (c) => (heads.has(c) ? 1 : 0));
    for (const c of patches(w, h, (i) => isH[i] === 1)) {
      if (c.length < headMin) continue;
      const cx = Math.round(c.reduce((s, i) => s + (i % w), 0) / c.length), cy = Math.round(c.reduce((s, i) => s + ((i / w) | 0), 0) / c.length);
      for (const i of c) { MOV[i] = 1; TOP[i] = 1; if (c.length <= headMax) { QX[i] = cx; QY[i] = cy; } }
    }
  }
  // per pixel that asks: the parts of the ripple and of the patch field that do not change with time
  const asks = [], AT = new Int32Array(n).fill(-1);
  const wet = (i) => WP && pixel(WP, x0 + (i % w), y0 + ((i / w) | 0)) >= 0;
  for (let i = 0; i < n; i++) if (MOV[i] || wet(i)) { AT[i] = asks.length; asks.push(i); }
  const m = asks.length, RS = new Float32Array(m), RC = new Float32Array(m), PA = new Float32Array(m), PS = new Float32Array(m), PC = new Float32Array(m), K = new Int32Array(m);
  asks.forEach((i, a) => {
    const qx = x0 + QX[i], qy = y0 + QY[i], u = qx + slant * qy;
    RS[a] = Math.sin((TAU * u) / ripple.len); RC[a] = Math.cos((TAU * u) / ripple.len);
    PA[a] = Math.sin(TAU * (qx / 17 + qy / 11)); PS[a] = Math.sin(TAU * (qx / 23 - qy / 13)); PC[a] = Math.cos(TAU * (qx / 23 - qy / 13));
    K[a] = steps((at + (u - mid) / ppm) / W.speed);
  });
  const GO = new Uint8Array(n), goes = (x, y) => x >= 0 && y >= 0 && x < w && y < h && GO[y * w + x] === 1, top = (x, y) => x >= 0 && y >= 0 && x < w && y < h && TOP[y * w + x] === 1;
  const anyMove = MOV.some((b) => b), out = [0, 0];
  const draw = (p, t, tint) => {
    const s = W.step(t), c = (TAU * ripple.waves * s) / N, cb = Math.cos(c), sb = Math.sin(c);
    for (let a = 0; a < m; a++) {
      const i = asks[a], g = lv(W.G, N, s, K[a]);
      GO[i] = RS[a] * cb - RC[a] * sb > ripple.thin || PA[a] * (PS[a] * cb + PC[a] * sb) > 1 - 2 * patch * g ? 1 : 0;
    }
    if (anyMove) p.warp(L, (X, Y) => {
      // the plant at the left comes over onto this pixel, or this pixel's plant has gone and what was at its left shows;
      // a head that stays is never covered by what slides under it, nor copied into the gap a leaf leaves beside it
      const x = X - x0, y = Y - y0, g = goes(x, y), gl = goes(x - 1, y);
      out[0] = X; out[1] = Y;
      if ((gl || (g && !top(x - 1, y))) && !(top(x, y) && !g) && pixel(L, X - 1, Y) >= 0) out[0] = X - 1;
      return out;
    }, tint, 1);
    else p.sprite(L, 0, 0, tint);
    if (WP) p.sprite(WP, 0, 0, (rgb, x, y, c2) => {
      const crest = Math.sin(TAU * (x / water.crest - (water.waves * s) / N + 0.3 * Math.sin((TAU * y) / 7))), dash = Math.sin(TAU * (y / 2.6 + x / 11));
      return crest > 0.7 && dash > -0.2 && GO[(y - y0) * w + x - x0] ? L.pal[up.get(c2) ?? c2] : tint ? tint(rgb, x, y, c2) : rgb;
    });
    for (const f of floats) p.sprite(f.part, lv(W.G, N, s, f.k) > 0.5 ? 1 : 0, 0, tint);
  };
  return Object.assign(draw, { parts: { ground: L, water: WP, floats: floats.map((f) => f.part) } });
}
