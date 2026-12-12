// What figures share: poses standing on one ground point, a breath, cloth that sways, soft puffs.
import { layer, at, clamp } from "./core.mjs";

/** Every pose of a drawing as a part, with the x its feet stand on, so poses swap without sliding. */
export function poses(G) {
  return G.figures.map((rows) => {
    const L = layer(rows, G.pal);
    let sx = 0, n = 0;
    for (let y = Math.floor(L.h * 0.9); y < L.h; y++) for (let x = 0; x < L.w; x++) if (at(L, x, y) >= 0) { sx += x; n++; }
    return Object.assign(L, { ax: Math.round(sx / n) });
  });
}

/** A pose standing on (gx, gy). `cloth` pixels slide by `sway(x, y)` px: into the air their edge really moves, against
 *  the body they stretch. Keep `sway` one sign over the whole cloth and growing away from where it hangs: a wave that
 *  changes sign down the cloth turns straight folds into zigzags.
 *  `sx`, `sy` stretch or squash the pose about its ground point by whole pixels (columns or rows repeat or drop): the
 *  in-between of a fast move, a crouch before a jump, the weight of a landing. Keep them within 0.9 to 1.15.
 *  `rise(y)` is how many pixels row y is lifted (0 to 3, never more for a lower row): a breath lifts the chest, then the
 *  shoulders, then the head; the row under each lift repeats, so nothing tears. `lean(y)` slides row y sideways by whole
 *  pixels: the weight going onto one leg. */
export function stand(p, L, gx, gy, { rise, lean, cloth, sway, tint, sx = 1, sy = 1 } = {}) {
  const ox = p.ox, oy = p.oy, foot = L.h - 1;
  p.ox += gx - L.ax; p.oy += gy - foot;
  p.warp(L, (X, Y) => {
    const y0 = Math.round(foot - (foot - Y) / sy);
    let y = y0;
    if (rise) for (let r = 3; r > 0; r--) if (rise(y0 + r) >= r) { y = y0 + r; break; }
    const x = Math.round(L.ax + (X - (lean ? lean(y) : 0) - L.ax) / sx), dx = cloth ? sway(x, y) : 0;
    if (dx) {
      const moved = at(L, x - dx, y);
      if (cloth.has(moved)) return [x - dx, y];
      if (cloth.has(at(L, x, y)) && moved < 0) return null;
    }
    return [x, y];
  }, tint, 3 + Math.ceil(Math.max(L.w * Math.abs(sx - 1), L.h * Math.abs(sy - 1))));
  p.ox = ox; p.oy = oy;
}

/** What a loose thing does after the body stops: it carries on by `amp`, swings back past rest and dies down.
 *  `s` is the time since the stop. Feed it to `sway` for cloth and hair, or to an offset for a weapon or a head. */
export const settle = (s, amp, hz = 2.4, decay = 4.5) => (s < 0 ? 0 : amp * Math.exp(-decay * s) * Math.cos(2 * Math.PI * hz * s));

/** A `sway` for the lower half of a hanging cloth (a coat's skirt, a cloak, a tunic) pushed `amp` px at the hem. */
export const skirt = (L, amp) => (x, y) => (y > L.h * 0.5 ? Math.round(amp * clamp((y - L.h * 0.5) / (L.h * 0.32))) : 0);

/** 1 while `a <= v < b`, else 0: the on and off of a beat. */
export const between = (v, a, b) => (v >= a && v < b ? 1 : 0);

/** Swings a part that hangs from a joint (an arm from a shoulder, a forearm from an elbow) without turning it: each row
 *  slides sideways in proportion to how far it is below the joint, so every pixel stays whole. `far` is the slide in
 *  px at row `bottom`. Returns the slide of any row, to move what the part holds: `p.sprite(hand, slide(bottom), 0)`. */
export function hang(p, S, top, bottom, far, tint) {
  const slide = (y) => Math.round(far * clamp((y - top) / (bottom - top)));
  p.warp(S, (x, y) => [x - slide(y), y], tint);
  return slide;
}

/** Runs `fn` with the painter in the pose's own coordinates, as `stand` draws it: for parts added on top of a pose. */
export function within(p, L, gx, gy, fn) {
  const ox = p.ox, oy = p.oy;
  p.ox += gx - L.ax; p.oy += gy - (L.h - 1);
  fn();
  p.ox = ox; p.oy = oy;
}

/** A soft translucent puff: breath, dust, snow knocked loose. */
export function puff(p, cx, cy, r, c, a) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d < 1) p.blend(x, y, c, a * (d < 0.65 ? 1 : 0.45));  // two flat tones with a hard edge: a soft falloff reads as a dot at this size
  }
}
