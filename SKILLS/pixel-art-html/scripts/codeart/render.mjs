// node render.mjs <asset.mjs> [--out <dir>] [--fps 20] [--normals]
// Plays every clip of an asset module and writes <out>/<id>/<clip>.bin (raw RGBA frames) and <clip>.json for pack.py.
// Prints the cost of a frame, and for a loop how many pixels differ between its first frame and the frame at its end.
// --normals also plays every clip as normals and as depth and writes <clip>-n.bin and <clip>-d.bin: the same frames, each
// pixel's normal in RGB, or its depth as a grey, with the colour's alpha (see `relief` in core.mjs; the asset tunes it in
// `meta.relief`).
// node render.mjs grids/<id>.mjs --normals [--relief '{"body":0}'] takes a grid straight from recover.py, with no asset
// written for it: a still drawing and its normals, one clip of one frame for each figure.
// --rest writes one more clip of one frame, `rest`: every part where it was painted, with no bend and no slide, and its
// maps. For an engine that moves the asset with its own wind: it wants the drawing at rest, not the loop.
// node render.mjs --selftest checks that the normals of a disc face outward.
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const args = process.argv.slice(2), flag = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);

if (args.includes("--selftest")) {
  const { layer, relief } = await import("./core.mjs");
  const R = 9, rows = Array.from({ length: 2 * R + 1 }, (_, y) => Array.from({ length: 2 * R + 1 }, (_, x) => (Math.hypot(x - R, y - R) <= R ? "0" : ".")).join(""));
  const S = layer(rows, [0x808080]), { nrm: n, dep } = relief(S), at = (x, y) => { const c = n[y * S.w + x]; return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; };
  const ok = at(1, R)[0] < 100 && at(2 * R - 1, R)[0] > 156 && at(R, 1)[1] > 156 && at(R, 2 * R - 1)[1] < 100 && at(R, R).every((v, i) => Math.abs(v - [128, 128, 255][i]) < 3) && (dep[R * S.w + R] & 255) > (dep[R * S.w + 1] & 255);
  console.log(ok ? "normals: a disc faces left, right, up and down at its rim and the viewer at its centre, and is deepest there" : `NORMALS WRONG: left ${at(1, R)} right ${at(2 * R - 1, R)} top ${at(R, 1)} bottom ${at(R, 2 * R - 1)} centre ${at(R, R)}`);
  process.exit(ok ? 0 : 1);
}

const file = resolve(args[0]), FPS = Number(flag("--fps", 20)), NORMALS = args.includes("--normals"), REST = args.includes("--rest");
if (!Number.isFinite(FPS) || FPS <= 0) throw new Error("--fps must be a positive number");
let A = await import(pathToFileURL(file));
// the asset's own copy of the runtime, so what is measured is what ships
const { createFrame, clearFrame, painter, composite, layer, FLAT } = await import(pathToFileURL(join(dirname(file), "..", "core.mjs")));
if (!A.draw && A.figures) {  // a grid from recover.py, with no asset written for it: each figure as it is, one frame
  const parts = A.figures.map((rows) => layer(rows, A.pal)), relief = JSON.parse(flag("--relief", "{}"));
  if (Array.isArray(relief.soft)) {  // "soft": ["#5a6a3a", ...]: every palette colour close to one of these
    const want = relief.soft.map((s) => parseInt(s.slice(1), 16)), near = (a, b) => Math.abs((a >> 16) - (b >> 16)) + Math.abs(((a >> 8) & 255) - ((b >> 8) & 255)) + Math.abs((a & 255) - (b & 255)) < 40;
    relief.soft = new Set(parts[0].pal.map((c, i) => (want.some((v) => near(c, v)) ? i : -1)).filter((i) => i >= 0));
  }
  A = {
    meta: { id: basename(file, ".mjs"), size: [Math.max(...parts.map((s) => s.w)), Math.max(...parts.map((s) => s.h))], origin: [0, 0], ppm: A.ppm, relief },
    clips: Object.fromEntries(parts.map((_, i) => [parts.length > 1 ? `still-${i}` : "still", { duration: 1 / FPS, loop: false, part: parts[i] }])),
    draw: (p, t, o) => p.sprite(A.clips[o.clip].part),
  };
}
const [w, h] = A.meta.size, dir = join(resolve(flag("--out", join(dirname(file), "..", "out"))), A.meta.id);
mkdirSync(dir, { recursive: true });

const clips = Object.entries(A.clips ?? { idle: { duration: A.meta.duration } });
if (REST) clips.push(["rest", { duration: 1 / FPS, loop: false, rest: true, of: clips[0][0] }]);
for (const [clip, c] of clips) {
  const n = Math.round(c.duration * FPS);
  if (!Number.isSafeInteger(n) || n < 1) throw new Error(`${clip}: duration must yield at least one frame at ${FPS} fps`);
  const f = createFrame(w, h), p = painter(f, ...A.meta.origin, undefined, false, !!c.rest), all = new Uint8Array(n * w * h * 4);
  const o = { clip: c.of ?? clip, seed: 1, ...A.meta.options };
  const shot = (t, out) => { clearFrame(f); A.draw(p, t, o); return composite(f, out); };
  const t0 = performance.now();
  for (let i = 0; i < n; i++) shot(i / FPS, all.subarray(i * w * h * 4, (i + 1) * w * h * 4));
  const ms = (performance.now() - t0) / n, loop = c.loop !== false;
  let seam = 0;
  if (loop) {
    const end = shot(c.duration);
    for (let i = 0; i < end.length; i += 4) {
      if (end[i] !== all[i] || end[i + 1] !== all[i + 1] || end[i + 2] !== all[i + 2] || end[i + 3] !== all[i + 3]) seam++;
    }
  }
  writeFileSync(join(dir, `${clip}.bin`), all);
  writeFileSync(join(dir, `${clip}.json`), JSON.stringify({ id: A.meta.id, clip, w, h, frames: n, fps: FPS, loop, normals: NORMALS, ppm: A.meta.ppm, pivot: A.meta.pivot, depthRange: A.meta.relief?.range ?? 48 }));
  if (NORMALS) {
    for (const [tag, depth, empty] of [["n", false, FLAT], ["d", true, 0]]) {
      const g = createFrame(w, h), q = painter(g, ...A.meta.origin, A.meta.relief ?? {}, depth, !!c.rest), map = new Uint8Array(all.length);
      for (let i = 0; i < n; i++) {
        clearFrame(g); A.draw(q, i / FPS, o);
        for (let k = 0, b = i * w * h * 4; k < w * h; k++, b += 4) {
          if (!all[b + 3]) continue;
          const v = g.color[k] ? g.color[k] & 0xffffff : empty;  // colour with nothing under it (a spark, dust in the air) faces the viewer, on the picture's plane
          map[b] = v >> 16; map[b + 1] = (v >> 8) & 255; map[b + 2] = v & 255; map[b + 3] = all[b + 3];
        }
      }
      writeFileSync(join(dir, `${clip}-${tag}.bin`), map);
    }
  }
  console.log(`${A.meta.id}/${clip}: ${n} frames ${w}x${h}, ${ms.toFixed(2)} ms a frame${loop ? (seam ? `, LOOP SEAM: ${seam} px differ at the wrap` : ", loop closes") : ""}${NORMALS ? ", normals and depth" : ""}`);
}
