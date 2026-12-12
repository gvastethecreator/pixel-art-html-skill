// Runtime: a drawing recovered as strings, cut into parts and redrawn by code every frame into two buffers
// (colour, and light added on top), at the art's own pixel size. No images, no dependencies.

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const hex = (s) => parseInt(s.slice(1), 16);
export const wave = (t, T, n = 1, ph = 0) => Math.sin(TAU * ((n * t) / T + ph));  // whole turns in T: a loop with no seam
export const hold = (t, fps = 12) => Math.floor(t * fps) / fps;  // poses hold on 12 fps steps; particles run at full rate
const CH = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Palette indices whose colour passes `pred(r, g, b)`: parts are told apart by colour, so a new palette does not break them. */
export const pick = (pal, pred) => new Set(pal.map((c, i) => [typeof c === "string" ? hex(c) : c, i]).filter(([c]) => pred(c >> 16, (c >> 8) & 255, c & 255)).map(([, i]) => i));

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function layer(rows, pal) {
  const w = rows[0].length, h = rows.length, idx = new Int8Array(w * h).fill(-1);
  rows.forEach((r, y) => { for (let x = 0; x < w; x++) if (r[x] !== ".") idx[y * w + x] = CH.indexOf(r[x]); });
  return { x0: 0, y0: 0, w, h, idx, pal: pal.map((c) => (typeof c === "string" ? hex(c) : c)) };
}
export const at = (L, x, y) => (x < L.x0 || y < L.y0 || x >= L.x0 + L.w || y >= L.y0 + L.h ? -1 : L.idx[(y - L.y0) * L.w + (x - L.x0)]);
const put = (L, x, y, v) => { L.idx[(y - L.y0) * L.w + (x - L.x0)] = v; };

/** The painted pixels of a rectangle (inclusive) that pass `pred(index, x, y)`. */
export function sel(L, [x0, y0, x1, y1], pred = () => true) {
  const out = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = at(L, x, y); if (v >= 0 && pred(v, x, y)) out.push([x, y]); }
  return out;
}

/** Takes those pixels out of `L` as a part of its own. */
export function cut(L, pts) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 + 1, h = Math.max(...ys) - y0 + 1;
  const S = { x0, y0, w, h, idx: new Int8Array(w * h).fill(-1), pal: L.pal };
  for (const [x, y] of pts) { put(S, x, y, at(L, x, y)); put(L, x, y, -1); }
  return S;
}

/** What a cut part covered: a hole with paint on both sides takes the nearer side's colour, and a hole over the air stays air.
 *  `edge`: a hole with paint on one side only is filled from that side. For a part that lay on the ground at the rim of
 *  a decal (a loose leaf, a pebble): what it leaves behind is ground, not air. */
export function heal(L, pts, reach = 3, edge = false) {
  const fills = [];
  for (const [x, y] of pts) {
    let one = -1, done = false;
    for (const [ax, ay] of [[1, 0], [0, 1]]) {
      let a = -1, b = -1;
      for (let d = 1; d <= reach && (a < 0 || b < 0); d++) { if (a < 0) a = at(L, x - ax * d, y - ay * d); if (b < 0) b = at(L, x + ax * d, y + ay * d); }
      if (a >= 0 && b >= 0) { fills.push([x, y, L.pal[a] < L.pal[b] ? a : b]); done = true; break; }  // the darker side: what sits behind is in shadow
      if (one < 0) one = Math.max(a, b);
    }
    if (!done && edge && one >= 0) fills.push([x, y, one]);
  }
  for (const [x, y, v] of fills) put(L, x, y, v);
}

export function createFrame(w, h) { return { w, h, color: new Uint32Array(w * h), light: new Float32Array(w * h * 3) }; }
export function clearFrame(f) { f.color.fill(0); f.light.fill(0); }

/** Chamfer distance, in pixels, from each pixel to the nearest one where `zero(i)`. `open`: the frame's edge counts too. */
function dist(w, h, zero, open) {
  const W = w + 2, d = new Float32Array(W * (h + 2)).fill(open ? 0 : 1e6), at = (x, y) => (y + 1) * W + x + 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[at(x, y)] = zero(y * w + x) ? 0 : 1e6;
  const pass = (x, y, s) => { const i = at(x, y); d[i] = Math.min(d[i], d[i - s] + 3, d[i - s * W] + 3, d[i - s * W - 1] + 4, d[i - s * W + 1] + 4); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) pass(x, y, 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) pass(x, y, -1);
  return (x, y) => d[at(x, y)] / 3;
}

export const FLAT = 0x8080ff;  // the normal that faces the viewer

/** A mean of `v` over the painted pixels within `r` of each one (two box passes each way). */
function smooth(v, on, w, h, r, wrap) {
  r = Math.max(1, Math.round(r));
  let a = Float32Array.from(v), b = new Float32Array(w * h);
  const cell = (x, y) => { if (wrap) { x = (x + w) % w; y = (y + h) % h; } return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x; };
  for (let pass = 0; pass < 4; pass++) {
    const ax = pass % 2 === 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!on[i]) continue;
      let sum = 0, n = 0;
      for (let k = -r; k <= r; k++) { const j = ax ? cell(x + k, y) : cell(x, y + k); if (j >= 0 && on[j]) { sum += a[j]; n++; } }
      b[i] = sum / n;
    }
    [a, b] = [b, a];
  }
  return a;
}

/** The depth and the normals of a part, one per pixel: `{ dep, nrm }`, each packed in 0xRRGGBB.
 *  `nrm` is n * 0.5 + 0.5: R +x to the right, G +y up, B to the viewer. `dep` is a grey: black is the picture's plane and
 *  white is `range` px (48) toward the viewer; a surface with no air in it sits at mid grey, so dents show too.
 *  The depth is built from the drawing, in art pixels, and its slope is the normal. What raises it:
 *  `body`   0 to 1. Every place swells to a round section of its own width: a trunk becomes a cylinder of its radius, a
 *           twig a thin one, a wide mass a big one. 1 is fully round, 0 a flat card (a decal, a sign).
 *  `shade`  0 to 1 and over. Dark is deep: the painted light and shade, at the size of `clump` px (5), becomes depth, so
 *           clumps of leaves stand out and the gaps between them sink. For foliage, grass, fur, rough rock and ground.
 *           Leave it 0 for a smooth thing painted lit from one side (a figure, a barrel): its lit side would lean out.
 *  `soft`   The palette indices of a soft material that sits in front of a hard one: the leaves of a tree over its wood,
 *           moss on a rock, fur on a body (from `pick`). The two then swell apart: every bough is its own cylinder, every
 *           mass of leaves its own lump, `front` px (6) in front of the wood, and `shade` works on the soft one only.
 *           Without `soft` the part is one body and `shade` works on all of it.
 *  `round`  px. The edge also rounds over this many pixels: the rim that catches a light from behind. 0 for a cut edge.
 *           A part with no air in it (a tile, a ground texture) is a surface: `body` and `round` do not apply to it.
 *  `forms`  0 to 1. Each form the ink lines close off (an arm over a coat, a fold, a plank) swells on its own, over `form`
 *           px. A colour darker than `ink` (luminance 0 to 1) is an ink line: a crease.
 *  `detail` How much of the finest painted light and shade becomes relief (bark, cloth grain, chips).
 *  `lift`   px added to the whole part: a part that hangs in front of what is behind it.
 *  `soften` px (1.2). The depth is smoothed over this much before its slope is taken, and no normal tilts more than `tilt`
 *           degrees (38). A drawing lit through hard, steep normals looks pressed in wax: every edge a bevel, every
 *           speck a dent. Soft, shallow ones read as a thing with volume. Raise `tilt` only for a hard-edged object.
 *  `strength` scales every slope. `wrap`: a tile that repeats, so its maps meet across the edges.
 *  Set them for the asset in `meta.relief` and for one part in `part.relief`. */
export function relief(S, o = {}) {
  if ((o.wrap || S.relief?.wrap) && !S.tiled) {  // a tile that repeats: worked on three by three of itself, and the middle one kept, so every term meets across the edges
    const { w, h } = S, big = new Int8Array(9 * w * h);
    for (let y = 0; y < 3 * h; y++) for (let x = 0; x < 3 * w; x++) big[y * 3 * w + x] = S.idx[(y % h) * w + (x % w)];
    const all = relief({ x0: 0, y0: 0, w: 3 * w, h: 3 * h, idx: big, pal: S.pal, relief: S.relief, tiled: true }, o), out = { nrm: new Uint32Array(w * h), dep: new Uint32Array(w * h) };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (const k of ["nrm", "dep"]) out[k][y * w + x] = all[k][(y + h) * 3 * w + x + w];
    return out;
  }
  const { body = 0.5, shade = 0, clump = 5, soft, front = 6, round = 6, forms = 0.5, form = 2.5, detail = 0.3, ink = 0.16, lift = 0, range = 48, soften = 1.2, tilt = 38, strength = 1, wrap = false, incline = 0 } = { ...o, ...S.relief };
  // A picture with no air in it is a surface (a tile). A small cut part that fills its own box (a 2 x 2 leaf, a pebble) is not: it is an object.
  const { w, h, idx } = S, n = w * h, air = idx.some((v) => v < 0) || Math.min(w, h) < 16, on = Uint8Array.from(idx, (v) => (v >= 0 ? 1 : 0));
  const pl = S.pal.map((c) => (0.3 * (c >> 16) + 0.55 * ((c >> 8) & 255) + 0.15 * (c & 255)) / 255), lum = Float32Array.from(idx, (v) => (v < 0 ? 0 : pl[v]));
  const dome = (d, R) => (R > 0 ? R * Math.sqrt(1 - (1 - clamp((d - 0.5) / R)) ** 2) : 0);  // a quarter circle: steep at the edge, level at R
  const edge = dist(w, h, (i) => !on[i], air), crease = dist(w, h, (i) => !on[i] || lum[i] < ink, air);
  const seen = (x, y) => { if (wrap) { x = (x + w) % w; y = (y + h) % h; } return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x; };  // ponytail: the creases do not wrap; solve them on a 3 x 3 tiling if a seam ever shows

  // the bodies: 1 the hard material (or the whole part), 2 the soft one. `own` is how far a pixel is from the edge of its own body
  // A material is a place, not a colour: bark and leaves share shades pixel by pixel, so a pixel is soft where most of what is round it is.
  const share = soft && smooth(Float32Array.from(idx, (v) => (soft.has(v) ? 1 : 0)), on, w, h, clump / 2, wrap);
  const grp = soft ? Uint8Array.from(idx, (v, i) => (v < 0 ? 0 : share[i] > 0.5 ? 2 : 1)) : on;
  const fromEdge = [1, 2].map((g) => (soft ? dist(w, h, (i) => grp[i] !== g, air) : edge));
  const own = (x, y, g) => (x >= 0 && y >= 0 && x < w && y < h && grp[y * w + x] === g ? fromEdge[g - 1](x, y) : 0);
  // how wide a body is at each place: the largest circle that fits inside it and covers the pixel
  let wide = new Float32Array(n);
  if (air && body) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const g = grp[y * w + x]; if (!g) continue;
      const d = own(x, y, g);
      wide[y * w + x] = Math.max(wide[y * w + x], d);
      if (d < own(x - 1, y, g) || d < own(x + 1, y, g) || d < own(x, y - 1, g) || d < own(x, y + 1, g)) continue;  // only a ridge pixel is the centre of such a circle
      const r = Math.ceil(d);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && grp[Y * w + X] === g && dx * dx + dy * dy <= d * d && wide[Y * w + X] < d) wide[Y * w + X] = d;
      }
    }
    const eased = [1, 2].map((g) => smooth(wide, grp.map((v) => (v === g ? 1 : 0)), w, h, 2, false));  // where a bough meets the trunk the width changes at once: ease it
    wide = wide.map((_, i) => (grp[i] ? eased[grp[i] - 1][i] : 0));
  }

  // dark is deep, at the size of a clump: the near light against the light of the wider place, in units of the part's contrast
  let clumps = null;
  if (shade) {
    const near = smooth(lum, on, w, h, clump / 3, wrap), far = smooth(lum, on, w, h, clump * 2, wrap);
    let m = 0, m2 = 0, k = 0;
    for (let i = 0; i < n; i++) if (on[i]) { m += lum[i]; m2 += lum[i] * lum[i]; k++; }
    const sd = Math.sqrt(Math.max(0, m2 / k - (m / k) ** 2)) + 0.02;
    clumps = near.map((v, i) => clamp((v - far[i]) / (2 * sd), -1, 1));
  }

  let H = new Float32Array(n);
  const base = air ? 0 : range / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, v = idx[i]; if (v < 0) continue;
    let mean = 0, k = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const j = seen(x + dx, y + dy); if (j >= 0 && on[j]) { mean += lum[j]; k++; } }
    const d = Math.max(0, own(x, y, grp[i]) - 0.5), R = Math.max(wide[i], d), isSoft = grp[i] === 2;
    H[i] = base + lift + incline * y + (isSoft ? front : 0) + (air ? body * Math.sqrt(d * (2 * R - d)) + dome(edge(x, y), round) : 0) + forms * dome(crease(x, y), form)
      + (clumps && (!soft || isSoft) ? shade * clump * clumps[i] : 0) + detail * 3 * (lum[i] - mean / k);
  }
  if (soften > 0) H = smooth(H, on, w, h, soften, wrap);
  const nrm = new Uint32Array(n), dep = new Uint32Array(n), byte = (v) => Math.round((v * 0.5 + 0.5) * 255), steep = Math.tan((tilt * Math.PI) / 180);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!on[i]) continue;
    const hgt = (dx, dy) => { const j = seen(x + dx, y + dy); return j < 0 || !on[j] ? (air ? lift : H[i]) : H[j]; };
    // a Sobel slope: it smooths across the direction it measures, so the steps of the distance do not show
    const gx = (hgt(1, -1) + 2 * hgt(1, 0) + hgt(1, 1) - hgt(-1, -1) - 2 * hgt(-1, 0) - hgt(-1, 1)) / 8;
    const gy = (hgt(-1, 1) + 2 * hgt(0, 1) + hgt(1, 1) - hgt(-1, -1) - 2 * hgt(0, -1) - hgt(1, -1)) / 8;
    const g = Math.hypot(gx, gy) * strength, ease = strength / Math.sqrt(1 + (g / steep) ** 2);  // a slope eases toward the steepest allowed and never passes it
    const nx = -gx * ease, ny = gy * ease, len = Math.hypot(nx, ny, 1);  // rows grow downward, so a depth that grows downward faces up
    nrm[i] = (byte(nx / len) << 16) | (byte(ny / len) << 8) | byte(1 / len);
    dep[i] = Math.round(255 * clamp(H[i] / range)) * 0x010101;
  }
  return { nrm, dep };
}
/** `normals`: relief options (see `relief`). The painter then writes each part's normals where it would write its colour,
 *  moved the same way, or its depth when `depth` is true. A pixel drawn one by one faces the viewer and keeps the depth of
 *  what is under it; light and translucent things write nothing. `p.pass` is "colour", "normal" or "depth".
 *  `rest`: every part is drawn where it was painted, whatever the asset asks: no bend, no slide. The asset at rest, for
 *  an engine that moves it with its own wind. */
export function painter(f, ox = 0, oy = 0, normals, depth = false, rest = false) {
  const { w, h, color, light } = f;
  const set = (x, y, c) => { x = Math.round(x) + p.ox; y = Math.round(y) + p.oy; if (x >= 0 && y >= 0 && x < w && y < h) color[y * w + x] = 0xff000000 | c; };
  const of = (S, i, v, tint, x, y) => (normals ? (S.maps ??= relief(S, normals))[depth ? "dep" : "nrm"][i] : tint ? tint(S.pal[v], x, y, v) : S.pal[v]);
  const p = {
    ox, oy, pass: normals ? (depth ? "depth" : "normal") : "colour",
    px(x, y, c) { if (!depth) set(x, y, normals ? FLAT : c); },
    get(x, y) { x = Math.round(x) + p.ox; y = Math.round(y) + p.oy; return x >= 0 && y >= 0 && x < w && y < h ? color[y * w + x] : 0; },
    /** Truly translucent: smoke, breath, a stain. */
    blend(x, y, c, a) {
      if (normals) return;
      x = Math.round(x) + p.ox; y = Math.round(y) + p.oy; if (x < 0 || y < 0 || x >= w || y >= h || a <= 0) return;
      const d = color[y * w + x], da = (d >>> 24) / 255, oa = a + da * (1 - a), k = (da * (1 - a)) / oa;
      const m = (sh) => Math.round(((c >> sh) & 255) * (1 - k) + ((d >> sh) & 255) * k);
      color[y * w + x] = ((Math.round(oa * 255) << 24) | (m(16) << 16) | (m(8) << 8) | m(0)) >>> 0;
    },
    light(x, y, c, k) {
      if (normals) return;
      x = Math.round(x) + p.ox; y = Math.round(y) + p.oy; if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = (y * w + x) * 3; light[i] += ((c >> 16) & 255) * k; light[i + 1] += ((c >> 8) & 255) * k; light[i + 2] += (c & 255) * k;
    },
    /** A soft pool of light; `only` keeps it on painted pixels (a candle lights the statue, not the air). */
    glow(cx, cy, r, c, k, only = false) {
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy) / r; if (d < 1 && (!only || p.get(x, y))) p.light(x, y, c, k * (1 - d) * (1 - d));
      }
    },
    line(x0, y0, x1, y1, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) p.px(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c); },
    /** A part where it was drawn, moved by whole pixels. `tint(rgb, x, y)` may recolour it. */
    sprite(S, dx = 0, dy = 0, tint) {
      if (rest) dx = dy = 0;
      for (let y = 0; y < S.h; y++) for (let x = 0; x < S.w; x++) {
        const v = S.idx[y * S.w + x]; if (v < 0) continue;
        set(S.x0 + x + dx, S.y0 + y + dy, of(S, y * S.w + x, v, tint, S.x0 + x, S.y0 + y));
      }
    },
    /** A part bent pixel by pixel: `from(x, y)` says which of its own pixels lands on (x, y), or null for none. Pixels stay whole. */
    warp(S, from, tint, pad = 4) {
      for (let y = S.y0 - pad; y < S.y0 + S.h + pad; y++) for (let x = S.x0 - pad; x < S.x0 + S.w + pad; x++) {
        const s = rest ? [x, y] : from(x, y); if (!s) continue;
        const sx = Math.round(s[0]), sy = Math.round(s[1]), v = at(S, sx, sy); if (v < 0) continue;
        set(x, y, of(S, (sy - S.y0) * S.w + (sx - S.x0), v, tint, sx, sy));
      }
    },
  };
  return p;
}

/** Colour, then light added on top, as RGBA bytes. Light in the air shows as its own colour with alpha. */
export function composite(f, out = new Uint8Array(f.w * f.h * 4)) {
  for (let i = 0; i < f.w * f.h; i++) {
    const c = f.color[i], a = c >>> 24, lr = f.light[i * 3], lg = f.light[i * 3 + 1], lb = f.light[i * 3 + 2], la = Math.min(255, Math.max(lr, lg, lb));
    if (!a && la < 8) { out[i * 4 + 3] = 0; continue; }
    const k = a / 255;
    out[i * 4] = Math.min(255, ((c >> 16) & 255) * k + lr); out[i * 4 + 1] = Math.min(255, ((c >> 8) & 255) * k + lg); out[i * 4 + 2] = Math.min(255, (c & 255) * k + lb);
    out[i * 4 + 3] = Math.max(a, la);
  }
  return out;
}

export const lighten = (c, k) => { const m = (sh) => Math.round(clamp((c >> sh) & 255, 0, 255) * (1 - Math.abs(k)) + (k > 0 ? 255 : 0) * Math.abs(k)); return (m(16) << 16) | (m(8) << 8) | m(0); };
