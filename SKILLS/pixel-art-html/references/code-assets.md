# Code assets: a pixel drawing redrawn and animated by code

Turn an existing pixel drawing (generated or hand-made, saved enlarged) into a JS module that redraws it every frame. The drawing keeps every pixel; code adds motion, detail and a normal map for lighting. Output plays live in a browser game or exports as sprite sheets for any engine.

Tools: `scripts/codeart/`. Needs Node 18+, and Python with numpy, scipy and Pillow.

## Kinds of asset

Name the kind first: it decides what moves and how its depth and normals are built (`meta.relief`, see Depth and normal maps). Decide the motion case by case: what the wind or the place would move in the real thing moves, with one wind direction for the whole scene; what would stand still stands still.

| kind | what code adds | `meta.relief` to start from |
|---|---|---|
| still prop (anchor, crate, bones) | nothing, or a glint: use the still path of step 6, no module | default |
| rock, boulder, cairn, stump, log | nothing; moss or grass painted on it may shimmer | `{ body: 0.8, forms: 0.8, shade: 1, clump: 4 }`: a hard body with cracks |
| prop with loose parts (tree with chains, sign, banner, rope) | the loose parts swing; drips, light | default; `lift` on a part that hangs in front |
| statue, structure, building, ship | the stone stays still; light, smoke, a flag, a drip | default; `{ body: 0.2, round: 3 }` when straight walls must stay flat |
| tree, bush | wind fitted to the species (see Wind) | `{ body: 0.35, round: 3, shade: 2, clump: 6, forms: 0.3, detail: 0.5 }`: dark is deep, so clumps, gaps, boughs and bark show |
| grass, flowers, ferns | a ripple or a nod in the wind | `{ body: 0.2, shade: 1.5, clump: 3 }` |
| flat thing on the ground (decal, puddle, stain, track) | a ripple, a few loose leaves that stir | `{ body: 0, round: 1, shade: 1.5, clump: 4 }`: it has no volume of its own |
| tile or ground texture (no air in the picture) | nothing, or a ripple whose phase makes whole turns across the tile | `{ wrap: true, shade: 1.5, clump: 4 }` |
| character | rest loop and acts between painted poses (see Characters) | default: `shade` stays 0 on a figure painted lit from one side |
| light source (lamp, candle, fire) | flicker and `p.glow` | default; see Maps limits for the lit pixels |
| fully procedural (spark, smoke, magic) | everything: no grid, only `draw` | none: nothing writes a map |
## Process

1. Fix the density with the user or the project: art pixels per metre (`--ppm`). Size in metres follows from it; do not pick metres first.
   - Done when one ppm value is named for this asset class.

2. Find the drawing at its first size before anything else. A file fitted to a game canvas or saved lossy is a shrunken copy: its art pixels are 2 to 4 source px with soft edges, and every tool here works worse on it. Look for the generator's own output: folders named `raw`, `originals` or `source`, the project's scratch or art-pipeline folders, the generator's library. Check it is the same drawing (lay both side by side).
   - Done when the source is the largest copy that exists, or the user has said there is no other. In a test on 36 drawings the step detector was right on every source of 8 px a pixel or more and wrong on 10 of the 23 smaller ones. A first-size file can still have small art pixels: on 10 trees at their first size, 3.5 source px a pixel, the detector gave two or three times the true step on 9. The size of the file proves nothing; the check pictures do.

3. Recover the grid.
   ```bash
   python <skill-dir>/scripts/codeart/recover.py <image> --id <id> --out <work> --ppm <ppm>
   ```
   Three pictures say whether the grid is right; open all three. `<id>-cells.png`: a piece of the source with the cells of half the step, the step and twice the step drawn on it; the panel whose cells hold one art pixel each is the true step (pass it with `--step` if it is not the middle one). `<id>-crops.png`: the three busiest pieces of the source, each above the same piece drawn back from the grid; look for a twig that broke, two leaves that merged, a colour that went grey (lower `--far` for a lost hue). `<id>.png`: the whole source next to the grid; it is shrunk, so it only shows gross errors. Generated pixel drawings often carry detail at half a pixel (a stair step, a thin rim). If the crops show it lost, halve the step: every big pixel becomes four cells and nothing is lost, at twice the density. Keeping the detail comes first; say the density you got. Doubled or merged pixels mean a wrong step: rerun with the `--step` the tool suggests, read `--curve` (the rebuild error by step: the art pixel is the last step before it climbs faster), or enlarge the source and count the source pixels of one art pixel. Report the printed size in metres; if it is too big for the project, ask for a source drawing with fewer pixels.
   - Done when the grid matches the source and the user accepts the size.

4. Say what each clip is before writing it, in two or three lines at the top of the module: who or what this is, what the motion must make the viewer feel (weight, readiness, menace, calm), its beats in order, and which part leads and which follows. A rest pose is a clip too: it needs breath, weight on the legs and one small change in the loop. If the brief cannot name the weight and the order of the beats, ask or look at a reference before authoring.
   - Done when every clip has its brief and each beat maps to a technique below.

5. Author `<work>/assets/<id>.mjs` (contract below). Read coordinates from the ruler in the preview, or print the grid rows as text for exact ones. Cut parts by colour plus a box. Start from the closest technique in the table.
   - Done when every moving part is cut and each clip has a duration.

6. Render and look. Add `--normals` when the project lights its sprites: it writes depth and normals.
   ```bash
   node <skill-dir>/scripts/codeart/render.mjs <work>/assets/<id>.mjs --normals
   python <skill-dir>/scripts/codeart/pack.py <work>/out/<id>
   ```
   Open `<clip>-frames.png` for pixels and `<clip>-strip.png` for motion. Fix the worst thing, render again. Three rounds minimum. Show the user the GIF: stills do not prove motion.
   A still asset needs no module: skip steps 4 and 5 and give `render.mjs` the grid itself, `<work>/grids/<id>.mjs`.
   For loops, compare the last exported pose → frame zero with neighboring steps at playback speed. `loop closes` compares RGBA at zero and one full period. It cannot catch a duplicate end pose, an extra hold or a velocity jump.
   Check one-shot clips through their last pose. Use the sprite sheet and its fps to verify timing in the target engine. GIF previews round frame boundaries to centiseconds and players may hold short frames longer.
   - Done when `render.mjs` prints `loop closes` for every loop, you have said what a frame costs (a figure of 270 x 370 px that is warped whole costs 2 to 5 ms; a still or a small prop under 1 ms), and the user has seen the GIF (and the depth row of `<clip>-n.png` and `<clip>-lit.gif` when maps were asked for).

7. Deliver the module with `core.mjs` (and `figure.mjs` and `wind.mjs` if used) for a JS game, or `<clip>-sheet.png` + `<clip>-sheet.json` for any other engine, with `<clip>-sheet-n.png` and `<clip>-sheet-d.png` when it has maps. Import sheets with nearest-neighbour filtering at the same ppm.
   - Done when the asset runs or imports in the target project.

## Depth and normal maps

`--normals` plays every clip twice more, as depth and as normals. A depth is built once for each part from its own pixels (`relief` in `core.mjs`), its slope is the normal, and both are then moved exactly as the colour is: a swinging chain, a breathing chest, a leaning tree and a swapped pose carry their maps with them.

- Output, the same frames and layout as the sheet:
  - `<clip>-sheet-n.png`: RGB is `n * 0.5 + 0.5` with R +x to the right, G +y up, B to the viewer; alpha is the colour's alpha. An engine that expects G down needs the green channel inverted.
  - `<clip>-sheet-d.png`: a grey. Black is the picture's plane, white is `range` px (48, in art pixels) toward the viewer; a surface with no air in it sits at mid grey. Use it for shadows inside the sprite, for light that falls off with depth, or to order parts.
- The depth is a sum of terms, each a field of `meta.relief` (or `part.relief` for one cut part):

  | field | default | raises |
  |---|---|---|
  | `body` | 0.5 | every place to a round section of its own width: a trunk or a limb becomes a cylinder of its radius, a wide mass a big dome. 1 is fully round, 0 a flat card |
  | `shade`, `clump` | 0, 5 | dark is deep: the painted light and shade at the size of `clump` px. Clumps of leaves, stones and bark ridges stand out; gaps, cracks, ruts and hollows sink. The main term for foliage, rough rock and ground |
  | `soft`, `front` | none, 6 | `soft` is the palette indices of a soft material in front of a hard one (green needles over a brown trunk, moss on a rock). The two swell apart, the soft one `front` px nearer, and `shade` works on the soft one only |
  | `round` | 6 | px. The edge, rounded over this many pixels: the rim a light from behind catches |
  | `forms`, `form` | 0.5, 2.5 | each form closed by ink lines (an arm over a coat, a plank, a fold), over `form` px. `ink` (0.16) is the luminance under which a colour is an ink line |
  | `detail` | 0.6 | the finest painted light and shade: bark, cloth grain, chips |
  | `lift` | 0 | px added to a whole part: one that hangs in front of what is behind it |
  | `incline` | 0 | px of height added per px down the part: a face that looks up (the cut top of a stump, a table top), cut as its own part |

  | `soften`, `tilt` | 1.2, 38 | nothing: they keep it gentle. The depth is smoothed over `soften` px before its slope is taken, and no normal tilts more than `tilt` degrees |

  `strength` scales every slope. `wrap: true` for a tile that repeats: it is worked on three by three of itself, so every term meets across the edges.
- Keep it soft. Hard, steep normals make a drawing look pressed in wax: every edge a bevel, every speck a dent. The maps should only turn the light a little across the big forms, so the asset reads as a thing with some volume and the drawing stays the drawing. Raise `tilt` or `detail` only for a hard-edged object, and look again.
- When one body gives a mound, cut parts. Touching stakes, a pile of stones, mushrooms on a log, a root over earth: `body` swells whatever is connected as one. Cut each thing as its own part (by area, with `sel` and a box or a line, not only by colour), give it its own `relief` and a `lift` if it stands in front, and draw the parts in order. Do the same for a dark smooth thing that `shade` sinks (an iron pot: its own part with `shade: 0`) and for a dark hollow that must read as a hole (its own flat part at the back).
- `soft` in a still: `--relief '{"soft":["#5a6a3a","#6f7c46"]}'` takes every palette colour close to one of those.
- Judge the depth first, on the third row of `<clip>-n.png` (stretched to the eye): it must read as the thing itself. A tree shows its trunk, its boughs, its masses of leaves and the dark gaps between them; a wall of planks shows planks. A smooth swelling of the silhouette is wrong: raise `shade` or `forms` and lower `body`. Pixel noise is wrong too: lower `detail`, enlarge `clump`, or drop `soft`.
- Then judge `<clip>-lit.gif`: the asset under one soft light that goes once round it, in six bands, with the shadows its depth casts on itself. The far side is a little darker, the near side a little brighter, nearer forms shade the ones behind, no flat face crawls with speckle, and it still looks like the drawing, not like an embossing of it.
- `soft` only works when the two materials have clearly different colours. Bark and leaves that share their olives give islands and speckle: leave it out there.
- A still: `node render.mjs <work>/grids/<id>.mjs --normals --relief '{"body":0}'`.
- A painting that is not on a lattice (see Gotchas) keeps its pixels and still gets maps: `python recover.py <image> --id <id>-maps --out <work> --step <source px / 256> --uniform --colors 60` makes a plain grid of 256 cells across, used only for the maps; render it with `--normals`. The engine draws the painting and samples the maps across it. `clump` is then in map pixels: a feature of 16 source px on a 1024 px painting is 4.
- `node render.mjs --selftest` must pass after any change to `relief`.

Limits. Say them to the user:
- The depth is guessed from one flat drawing. It gives structure, volume and rim, not true geometry. A prop that needs real facets needs maps from a 3D model.
- Dark is deep is true of foliage, rock and ground, and false of a smooth thing painted lit from one side: there `shade` leans the lit side toward the viewer. Keep it 0 on figures.
- Light painted into the drawing stays there. A figure painted lit from the left keeps that light under a light from the right.
- Lit pixels (a flame, a window, a glowing eye) are darkened by a light pass like any other pixel. Keep them out of it in the engine: draw them with `p.light`/`p.glow` so they sit in the additive buffer, or mask them there.
- The engine should shade in bands, as the preview does. Smooth shading over a pixel drawing breaks its palette.
## Asset module contract

```js
import * as G from "../grids/<id>.mjs";            // ppm, pal, figures (one grid per figure or pose)
import { layer, sel, cut, heal, pick, wave } from "../core.mjs";

export const meta = { id, size: [w, h], origin: [ox, oy], ppm: G.ppm, pivot: [x, y], duration, relief: {} };  // relief: optional
export const clips = { idle: { duration: 4 }, attack: { duration: 2, loop: true } };  // optional
export function draw(p, t, o) { /* o.clip, o.seed */ }
```

- Coordinates are the grid's own; `origin` is the margin left for motion. `pivot` is the ground point.
- `draw` is a pure function of `t`: no `Math.random`, no `Date`. Loops use `wave(t, T, n)` with whole `n`.
- Cut parts once at module load, never inside `draw`.

## Runtime (`core.mjs`, `figure.mjs`, `wind.mjs`)

| call | does |
|---|---|
| `layer(rows, pal)` | grid of strings to a part |
| `pick(pal, (r, g, b) => bool)` | palette indices by colour; survives a new palette |
| `sel(L, [x0, y0, x1, y1], pred)` | painted pixels of a box |
| `cut(L, pts)` / `heal(L, pts)` | take pixels out as a part / fill what they covered where paint surrounds it |
| `p.sprite(S, dx, dy, tint)` | part moved by whole pixels |
| `p.warp(S, from, tint)` | part bent pixel by pixel: `from(x, y)` returns its source pixel or null |
| `p.px`, `p.blend`, `p.line` | opaque pixel, translucent pixel, line |
| `p.light`, `p.glow(x, y, r, c, k, only)` | additive light; `only` keeps it on painted pixels |
| `relief(S, opts)`, `painter(f, ox, oy, opts, depth)`, `p.pass` | a part's depth and normals; a painter that writes one of them in place of colour (`render.mjs --normals` uses it); `"colour"`, `"normal"` or `"depth"`, for code that must draw differently in a pass |
| `wave`, `hold(t, 12)`, `rng(seed)`, `clamp`, `lighten` | loop phase, 12 fps pose steps, seeded random |
| `poses(G)`, `stand(p, L, gx, gy, opts)`, `puff(...)` | poses sharing one ground point; breath, cloth sway, stretch and squash (`sx`, `sy`); soft translucent puff |
| `settle(s, amp, hz, decay)`, `skirt(L, amp)`, `between(v, a, b)` | follow-through; a sway for a hanging cloth; the on and off of a beat |
| `hang(p, S, top, bottom, far)` | swings a hanging part without turning it: rows slide in proportion to their distance below the joint; returns the slide of a row, for what the part holds |
| `within(p, L, gx, gy, fn)` | draw in a pose's coordinates: parts added on top of a pose |

## Techniques

| motion | how |
|---|---|
| hanging part (chain, rope, banner) | `cut` by colour in a box; `p.warp` rows by `amp * d^1.3 * swing(t - lag * d)`; period from length: `2π√(len / ppm / 9.8)`. A rag or banner in the wind: `hanging` (see Wind) |
| wind in a tree, bush, grass, flowers, a rag, a decal, a puddle | see Wind |
| rest pose | one pixel each, on 12 fps steps, in an 8 s loop: the chest lifts, the shoulders and head follow a few steps later and come down after it (`stand` `rise(y)`); once in the loop the trunk slides a pixel over the hips with the head last (`lean(y)`) and a two-step dip (`sy: 0.985`); the cloth arrives last (`settle`). Alive, not busy |
| cloth, hair, fur | pixels picked by colour slide by `sway(x, y)`; into air the edge moves, against the body it stretches (`stand` `cloth`). One sign over the whole cloth, growing away from where it hangs: a wave that changes sign down the cloth turns straight folds into zigzags |
| attack, hit, fall | swap whole poses on 12 fps steps: lean back before the blow, freeze 0.06–0.2 s on contact, overshoot; draw trail, dust, flash by code at full rate |
| drip, drop | pixel gathers, falls `y = y0 + (9.8 * ppm / 2) * s²`, splashes, stain fades with `p.blend` |
| fire, glint, glow | pixels plus `p.glow`; flicker from two `wave`s of unrelated whole frequencies |
| slow pulse on a material | `tint` pixels of one colour set where `wave(t, T, n, -y / k)` passes a threshold |

## Wind (`wind.mjs`)

First ask how the target engine treats wind. If it already bends sprites in its own wind, mirrors instances, or forbids frame-animated scenery, do not ship a wind loop: two winds stack, a lean baked into the frames points the wrong way on a mirrored instance, and a fixed loop ignores the engine's calm, storm and change of direction. Deliver the drawing at rest with its maps (`render.mjs <asset> --normals --rest` writes the clip `rest`: every part where it was painted, with no bend and no slide; frame 0 of a wind loop is not at rest) and let the engine's wind move it; keep the loop as the reference for what that wind should do to this drawing (which parts move, how far, in what order). Ship the loop only where nothing else moves the asset.

One wind for a scene: `const W = wind({ T: 8, breeze: 0.3, gusts: [[0.2, 1], [0.62, 0.7]], rise: 0.06, fall: 0.2, speed: 3 })`. Give the same `W` (same `T` and gusts) to every asset of the scene, and each its `ppm` and `at` (where it stands, in metres along the wind): a gust then crosses the scene from left to right and the trees take it one after another. The wind blows toward +x. Make the motion once at module load and call it in `draw`: `const motion = plant(S, W, {...})`, `export function draw(p, t) { motion(p, t); }`.

Every motion only chooses which pixel lands where, so colour, normals and depth move together. What moves is laid over its lee side, so no hole opens; wood that does not move by itself is never covered; a piece (a lit leaf, a clump, a flower head, a leaflet) moves whole; foliage is a place, not only a colour.

| kind | call | options that matter | check |
|---|---|---|---|
| old massive tree (oak) | `plant` | `leaf`, `wood`, `crown`; `shimmer: { lit, outer: 20, amount: 0.5, waves: 2, length: 70 }`; `boughs: { r0, r1, lag }`; no `lean` | only the lit clumps near the crown's edge flick; trunk and low limbs never change |
| light or young tree, poplar | `plant` | `lean: 2, bend: 1.3`; `push: { size: 10 }`; `shimmer: { mode: "tremble", size: 3, amount: 0.2 }` | the lean steps sit high in the crown; leaves flick whole, never half a leaf |
| tall pine (mast) | `plant` | `lean: 2, bend: 1`, `solid` for the bare trunk below the crown; a faint `shimmer` | the trunk stays a straight line as it leans |
| spruce, crooked pine pads | `plant` | `tiers: { from: 0.35, lagY: 1.2, lagX: 0.4, on: 0.55 }`, `limbs: true` for flat pads; `fill: 2` | the dip runs top tier first, tips last; no slit between a leaf that dips and one that does not |
| dead tree, broken pine | `plant` | `wood` = every bark colour; `twigs: { thin: 2.5, reach: 5, tip: 3 }`; for living boughs on a dead trunk, `tiers` with `solid` for the trunk | only twig ends against the sky move; the sky shows where they were; no hole where a twig crosses a limb |
| willow, lichen beards, birch sprays | `plant` | `hang: { set, px, len, lag, stir }` (willow `px: 2.5, len: 34, lag: 1.2, stir: 1`; birch `px: 2, len: 50, lag: 0.5, stir: 0.5`); `solid` for white bark | strands slide whole, the tip last, without zigzag; a thin strand stays joined where its slide steps |
| bush, shrub (no trunk) | `plant` | `push: { size: about a leaf, from: 0.55, climb: 0.25 }`, `shimmer`, `wood` + `fill: 3`, `crown` above the leaves on the ground; never `lean` | the top leans leaf by leaf; stems stay |
| grass, ferns | `herbs` | `px: 2.4, soil, curve: 1.3, waves: 3, len: 64`; `stiff` for ferns | blades bend in order from left to right; the earth never moves |
| wild flowers | `herbs` | `px: 1.1, soil`, `heads: { set }` | each head moves whole and nods out of step with its neighbour |
| thorn thicket | `herbs` | `shoots: { reach: 6, thin: 0.6 }, px: 1.5` | the dense tangle never moves |
| rag, banner, cord | `hanging` | `box`, `paint`, `top` (a row, or a function of x for a slanting pole), `bottom`, `px`, `lag: 0.3` | the tip goes last and furthest; a thin tail never breaks; draw the rest first |
| flowers, clover, ferns lying flat (decal) | `ground` | `plants`, `heads`, `headShare` (0 keeps a frond's leaflets apart by colour) | heads move whole and are never covered; stones and soil stay |
| puddle | `ground` | `water: { set, floats }`; give `.parts.water` a flat `relief` | wavelets only where a gust passes; floating leaves shift whole and leave water under them |

Check every wind asset on its change maps between consecutive frames (the pixels that changed, enlarged): they should be whole leaves, heads or twigs, never single pixels torn out of a mass and never a column of the trunk. `plant` exposes its masks on the returned draw (`foliage`, `wood`, `leaves`, `lit`, `twigs`, `strands`, `lean`) to see what it found. Nobody has judged a wind by stills: play the GIF, and show it to the user.
## What this method is good at, and where it stops

It works when the drawing stays whole and code moves it a little: a tree whose chains swing, a statue with a tear and candle light, a standing figure that breathes, shifts its weight and lets its cloth settle, a change between two painted poses with dust and a flash. Do that, and do it well.

It does not make new body motion. On a character, these were tried and the owner rejected every one as worse than the plain result: sliding or turning cut limbs, limbs redrawn by code, a marionette of pieces, more poses or loose pieces asked from an image model (it ignores which limb leads and does not keep pieces at the figure's scale). Do not offer them again as the way forward. If a character needs a walk or an attack that no painted pose shows, say so: that motion has to be painted or come from the project's own animation sheets.

## Characters: motion comes from painted poses

Do not invent a character's motion from one or two drawings. Sliding and redrawing parts gives a few pixels of movement, and an image model asked for new poses ignores which limb leads. Look first for what the project already has painted: a sheet of key poses or animation frames of the same character.

- Recover the whole sheet in one run, so every pose shares the step and the palette. Check the step by the grid's error against the source: the art pixel is the largest step before the error starts to climb.
- A clip is a list of beats on 12 fps steps: `[steps, pose, { over, sx, sy, push, flash, dust }]`. The code adds only what sells the change of pose: the pose arrives stretched and a little past its mark, cloth is thrown the other way and settles (`settle`), a white step on a hit, dust on a landing.
- Brief first: which painted poses, in which order, and what each beat must make felt.
## More motion from the same drawing

A pose swap can only show the poses that exist. In-betweens by code make the change read, on 12 fps steps, with the poses that exist:
   - before a move, one step of the old pose squashed (`stand` `sy: 0.96`);
   - the new pose arrives one step early, stretched toward where it goes (`sx: 1.07`–`1.13`) and short of its mark, then lands past its mark and comes back a pixel a step;
   - on contact, hold the pose and stop the effects' clock for 0.06–0.2 s;
   - after every stop, cloth and hair carry on: feed `settle(t - stop, amp)` to `sway`, with the sign of the motion that just ended;
   - on the way back, one step of the old pose squashed (`sx: 0.93`), then the rest pose with `sy: 0.96` for one step.
   A trail comes with the hit and ends at the blade. Dust is flat clumps of two tones, never a soft falloff. Judge it on consecutive steps, not samples.


## Gotchas

- Density belongs to each drawing: in one project the same generator gave 15 px/m for a tall pine and 450 px/m for a small stone, because every drawing fills the same canvas. Report the table (id, grid, px/m) and let the user decide what to do with the outliers; do not resample to even them.
- Never resample a recovered grid or a source to fit a size. Shrinking to 60–80 % erases faces and thin lines.
- Generated pseudo pixels are not a uniform lattice. `recover.py` follows cell borders one by one; a drawing with half-pixel details can fool the step detector. Always confirm on the preview.
- All poses of one image share one step and one palette. Poses from separate images need the same `--step`.
- Tell parts apart with `pick` and a box, not palette letters: a re-recovery changes the letters.
- Flat cloth that speckles after recovery is one painted shade split in two by compression noise: raise `--sep` (palette colours closer than it merge). Compare the folds with the source before animating; motion makes speckle worse.
- `heal` fills only holes with paint on both sides. A part that covered air leaves air.
- A light added over air shows as its own colour with alpha in a sheet; keep `only` on for light that belongs on the object.
- Half and double of the true step fit almost as well as the step, and the detector does take one for the other: of 128 ground tiles of one project it halved the step on about half. Always open `<id>-cells.png` (a piece of the source with the cells of half the step, the step and twice the step drawn on it): the step is right when every art pixel sits in one cell. A step too large gives a clean grid with less detail; a step too small doubles every pixel and the asset comes out twice its size.
- A source already shrunk to under 3 source px per art px (a game file fitted to a small canvas) recovers with loss: thin lines break and close colours merge. Ask for the drawing at its first size before accepting that grid.
- The step detector can fail on a thin, sparse drawing (a bare birch): `recover.py` prints SUSPICIOUS when a figure comes out under 24 px. Use `--curve`, then `--step`.
- Some generated "pixel" paintings are not on a lattice at all: their squares are one size but staggered, row against row (ground textures of one project were). Then no step is right: `<id>-cells.png` shows art pixels cut by every grid, and the grid next to the source loses twigs and stones. Do not force it. Show the user the source beside the grid and offer to keep the painting and derive only its maps (`--uniform`).
- A minority hue that turns into its neighbour (dark blue berries into brown-black, cool grey leaves into beige, a patch of bright lichen into olive) does not come back with more `--colors` or a lower `--far`. Force it: `--keep "#rrggbb,..."` with the colour as the source has it. When warm greys and moss merge into olive across the whole drawing, raise `--chroma` (3 to 5). A grid has letters for 62 colours.
- For an engine, the density of an asset is its opaque grid width over the width the engine draws that opaque part at: the width in the engine's code or data (not the one in a description) times the share of the canvas the drawing fills. Record where the width was read. In one project the descriptions were off by up to three times.
- When the engine shows everything at one pixel size, look at each asset at that size before calling it done (a whole-factor reduction by majority colour beside the grid). Under about 40 px across, thin stems, twigs and small separate things (flowers, mushrooms, bones, a stump's cut top) turn to speckle. Name those to the user: it is a decision about the engine's density or about the drawing, not something a better recovery fixes.
- A flat thing on the ground (a decal: needles, twigs, a puddle) takes `body: 0`; even 0.1 swells its outline into a pillow with a ring. An engine that bakes decals into the ground turned and scaled cannot show them pixel-true: treat them like ground paintings, maps only.
- Run one recovery at a time. `recover.py` and `pack.py` keep numpy to one thread (a process with one thread per core reserved 1.6 GB of memory on a 24-core machine); your own numpy scripts need `OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1`.
- `recover.py --selftest` must pass after any change to the detector.
