"""Recover the true pixel grid of a pixel drawing that was saved enlarged: one art pixel per cell, never resampled.

    python recover.py <image> --id tree --out <work> [--ppm 24] [--colors 40] [--step 8] [--zoom 4]
    python recover.py --selftest

Each figure in the image (a prop, or several poses of one character) becomes one grid of palette letters in
<work>/grids/<id>.mjs. Three pictures say whether the grid is right: <work>/grids/<id>-cells.png (a piece of the source with
the cells of half the step, the step and twice the step drawn on it), <id>-crops.png (the three busiest pieces of the
source, each above the same piece drawn back from the grid) and <id>.png (the whole source next to the grid, with a
ruler). The runtime (core.mjs,
figure.mjs, wind.mjs) is copied into <work> when missing. Needs numpy, scipy and Pillow.

The size in metres follows from the density (`--ppm`, art pixels per metre): the tool prints it and does not shrink a
drawing to fit a size. A drawing that must be smaller needs fewer pixels at the source.
"""
import os

for _v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_v, "1")  # numpy's maths library reserves memory for every core at start-up (1.6 GB on 24 cores, measured) and this script gains nothing from it
import argparse
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from scipy.cluster.vq import kmeans2

HERE = Path(__file__).parent
CH = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
SEP = 18  # two palette colours closer than this (in `lab`) are one shade
FAR = 20  # a cell further than this (in `lab`) from every palette colour earns a colour of its own
CHROMA = 2.0  # how much hue counts against light in `lab`; raise it (--chroma) when a warm grey or a moss turns into the olive next to it
KEEP = []  # colours forced into the palette (--keep): a minority hue the clustering drops (a berry, a lichen, a cool grey leaf)
UNIFORM = False  # cells of exactly the step, no borders followed: a painting that is not pixel art, gridded only to get its maps


def opaque(a):
    if (a[..., 3] < 250).mean() > 0.05:
        return a[..., 3] > 127
    lab, _ = ndi.label(a[..., :3].min(2) > 232)  # a white page: only what touches the border, so a white highlight inside stays
    edge = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    page = np.isin(lab, edge[edge > 0])
    inner, _ = ndi.label((a[..., :3].min(2) > 245) & ~page)  # the page seen through a closed gap: inside a bent arm, between the legs
    big = np.nonzero(np.bincount(inner.ravel()) > 150)[0]
    return ~(page | np.isin(inner, big[big > 0]))


def profiles(a, mask):
    """How much colour changes between neighbour columns and between neighbour rows, on the figure only."""
    g = a[..., :3].astype(np.int32)
    on = ndi.binary_dilation(mask, iterations=2)
    return (np.abs(np.diff(g, axis=1)).sum(2) * on[:, 1:]).mean(0), (np.abs(np.diff(g, axis=0)).sum(2) * on[1:]).mean(1)


def track(e, P):
    """Cell borders along one axis. The pseudo pixels of a generated drawing are not all one size, so the borders are
    followed one by one: each is looked for one step after the last, and where the paint is flat the pace is kept."""
    strong, r = np.percentile(e, 70), max(1, round(P * 0.22))
    ph = max(np.arange(0, P, 0.5), key=lambda o: e[np.round(np.arange(o, len(e) - 1, P)).astype(int)].sum())
    b, ok = [float(ph)], [True]
    while b[-1] + P < len(e) - 1:
        pred = b[-1] + P
        lo, hi = max(int(b[-1]) + 1, round(pred) - r), min(len(e), round(pred) + r + 1)  # always past the last border, or a small step never ends
        j = lo + int(np.argmax(e[lo:hi] - 0.05 * strong * np.abs(np.arange(lo, hi) - pred)))
        ok.append(bool(e[j] > strong))
        b.append(float(j) if ok[-1] else pred)
    return np.array(b), np.array(ok)


def step_of(profs):
    """One step for the whole picture, so every pose keeps the same scale. The art pixel is the largest step whose
    borders still hold most of the colour changes: half of it also fits (and would double the drawing's size in
    metres), and twice it leaves half of the changes inside the cells."""
    def fit(P):
        got, steps = [], []
        for e in profs:
            b, ok = track(e, P)
            near = np.zeros(len(e), bool)
            for d in (-1, 0, 1):
                near[np.clip(np.round(b).astype(int) + d, 0, len(e) - 1)] = True
            got.append(e[near].sum() / e.sum())
            hit = np.nonzero(ok)[0]
            steps.append((b[hit[-1]] - b[hit[0]]) / max(1, hit[-1] - hit[0]))
        return float(np.mean(got)), float(np.median(steps))
    # borders are counted with one pixel either side, so a step of p holds 3/p of the changes by chance alone
    ranked = sorted(np.arange(2, 40.5, 0.5), key=lambda p: 3 / p - fit(p)[0])
    others = []
    for p in ranked[1:]:  # the next best steps that are really different, for when the first is wrong
        if len(others) < 2 and all(abs(p / q - 1) > 0.2 for q in [ranked[0], *others]):
            others.append(float(p))
    P = ranked[0]
    for _ in range(2):  # a step a little off still lands on the true borders: their mean spacing is the step
        P = fit(P)[1]
    return P, [round(fit(fit(p)[1])[1], 1) for p in others]


def cells(a, mask, prof, P, where=False):
    """One figure's own grid: (colours h x w x 3, painted h x w). `where`: also the cell of every source column and row."""
    centres, of = [], []
    for e in prof:
        if UNIFORM:
            b = np.arange(0, len(e) + 1 + P / 2, P)
        else:
            b = track(e, P)[0] + 1
            b = np.concatenate([np.arange(b[0] - P, -P / 2, -P)[::-1], b, [len(e) + 1]])
        centres.append(np.clip(((b[:-1] + b[1:]) / 2).astype(int), 0, len(e)))
        of.append(np.clip(np.searchsorted(b, np.arange(len(e) + 1), side="right") - 1, 0, len(b) - 2))
    cx, cy = centres
    k = 3 if P >= 3 else 1  # the centre of each cell, away from its soft border; a cell under 3 px has no room for it
    rgb = np.stack([ndi.median_filter(a[..., c], k) for c in range(3)], -1)[cy][:, cx]
    on = ndi.median_filter(mask.astype(np.uint8), k)[cy][:, cx] > 0
    return (rgb, on, of[0], of[1]) if where else (rgb, on)


def curve(a, boxes, profs, steps):
    """How far the grid drawn back at the source's size is from the source, for each step (mean colour difference on the
    figures). It grows slowly up to the true art pixel and faster after it: the art pixel is the last step before the climb."""
    out = []
    for P in steps:
        tot = n = 0
        for (s, m), p in zip(boxes, profs):
            rgb, _, ox, oy = cells(a[s], m, p, P, True)
            tot += (np.abs(a[s][..., :3].astype(np.int32) - rgb[oy][:, ox]).sum(2) * m).sum()
            n += m.sum()
        out.append(tot / n)
    return out


def lab(rgb):
    """sRGB 0-255 -> OKLab x 1000 with a and b doubled: a change of hue weighs more than a small change of light."""
    c = np.asarray(rgb, np.float64) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    l = np.cbrt(0.4122214708 * c[..., 0] + 0.5363325363 * c[..., 1] + 0.0514459929 * c[..., 2])
    m = np.cbrt(0.2119034982 * c[..., 0] + 0.6806995451 * c[..., 1] + 0.1073969566 * c[..., 2])
    s = np.cbrt(0.0883024619 * c[..., 0] + 0.2817188376 * c[..., 1] + 0.6299787005 * c[..., 2])
    return np.stack([(0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s) * 1000,
                     (1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s) * 1000 * CHROMA,
                     (0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s) * 1000 * CHROMA], -1)


def palette(rgb, n):
    """The colours of the drawing, the rare ones too. A palette that follows only how many cells have a colour spends
    itself on the dominant browns of a thicket and maps a few olive leaves, some berries or grey stones onto them. So:
    k-means of the cells in `lab`, then a colour of its own for every group of cells still further than FAR from all of
    them. Each colour is the mean of the real cells it owns, so none is invented. Twins closer than SEP merge."""
    x = rgb.reshape(-1, 3).astype(np.float64)
    rs = np.random.default_rng(7)
    sample = x[rs.choice(len(x), 40000, replace=False)] if len(x) > 40000 else x
    S = lab(sample)
    few = np.unique(np.round(S), axis=0)  # a drawing with a handful of flat colours needs no clustering
    pal = list(few) if len(few) <= max(8, int(n * 0.55)) else list(kmeans2(S, max(8, int(n * 0.55)), seed=7, minit="++", iter=30)[0])
    for _ in range(60):
        if len(pal) >= n:
            break
        far = S[np.sqrt(((S[:, None, :] - np.array(pal)[None]) ** 2).sum(-1)).min(1) > FAR]
        if len(far) < max(6, 0.0004 * len(S)):
            break
        k = min(4, n - len(pal), max(1, len(far) // 30))
        c, lb = kmeans2(far, k, seed=7, minit="++", iter=20)
        new = [c[j] for j in range(k) if (lb == j).sum() >= 4]
        if not new:
            break
        pal += new
    owner = ((S[:, None, :] - np.array(pal)[None]) ** 2).sum(-1).argmin(-1)
    count = np.bincount(owner, minlength=len(pal))
    real = np.array([sample[owner == i].mean(0) if count[i] else np.zeros(3) for i in range(len(pal))])
    L, keep = lab(real), []
    for i in np.argsort(-count):  # compression noise splits one painted shade into near twins, and flat cloth then speckles between them
        if count[i] and all(np.sqrt(((L[i] - L[k]) ** 2).sum()) > SEP for k in keep):
            keep.append(i)
    return np.clip(np.round(real[sorted(keep)]), 0, 255).astype(np.float32)


def nearest(rgb, pal):
    return ((lab(rgb)[..., None, :] - lab(pal)) ** 2).sum(-1).argmin(-1)

def dehalo(rgb, on):
    """A drawing on a white page keeps a pale rim where its edge was softened. Rim cells are near white and touch the air."""
    on = on.copy()
    pale = rgb.min(-1) > 215
    for _ in range(2):
        on &= ~(pale & ndi.binary_dilation(~on))
    return on


def recover(a, colors=40, step=0.0):
    """RGBA array -> (grids of palette indices with -1 for air, palette, step, the figures' source boxes and masks)."""
    # a painting gridded for its maps is taken whole: pale snow or sand in it is not a white page
    mask = np.ones(a.shape[:2], bool) if UNIFORM and (a[..., 3] > 250).all() else opaque(a)
    lab, _ = ndi.label(ndi.binary_dilation(mask, iterations=12))
    boxes = [(s, (lab[s] == i + 1) & mask[s]) for i, s in enumerate(ndi.find_objects(lab))]
    boxes = [(s, m) for s, m in boxes if m.sum() > 0.05 * max(m.sum() for _, m in boxes)]
    band = max(s[0].stop - s[0].start for s, _ in boxes) * 0.5
    boxes.sort(key=lambda b: (round(b[0][0].start / band), b[0][1].start))  # reading order
    profs = [profiles(a[s], m) for s, m in boxes]
    step, others = (step, []) if step else step_of([e for p in profs for e in p])
    figs = [cells(a[s], m, p, step) for (s, m), p in zip(boxes, profs)]
    figs = [(rgb, dehalo(rgb, on)) for rgb, on in figs]
    pal = palette(np.concatenate([rgb[on] for rgb, on in figs]), colors)
    for k in KEEP:  # `lab` is a local below (ndi.label), so the module's function is fetched by name
        if np.sqrt(((globals()["lab"](k) - globals()["lab"](pal)) ** 2).sum(-1)).min() > SEP / 2:
            pal = np.vstack([pal, np.array(k, np.float32)[None]])
    if len(pal) > len(CH):
        raise SystemExit(f"{len(pal)} colours, and a grid has letters for {len(CH)}: lower --colors, raise --far or --sep")
    grids = []
    for rgb, on in figs:
        g = np.where(on, nearest(rgb, pal), -1)
        painted = g >= 0
        alone = painted & (ndi.convolve(painted.astype(int), np.ones((3, 3), int), mode="constant") == 1)
        g = np.where(alone, -1, g)  # a lone pixel in the air is a stray mark
        ys, xs = np.nonzero(g >= 0)
        grids.append(g[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1])
    return grids, pal, step, boxes, others


def overlay(a, mask, prof, steps, z=8, span=96):
    """A piece of the source, enlarged, with the cell borders of each step drawn on it. The step is right when every art
    pixel sits in one cell: two art pixels in a cell mean the step is too large, a pixel cut in two that it is too small."""
    ys, xs = np.nonzero(mask)
    y0 = int(np.clip(np.median(ys) - span // 2, 0, max(0, a.shape[0] - span)))
    x0 = int(np.clip(np.median(xs) - span // 2, 0, max(0, a.shape[1] - span)))
    crop = np.where(mask[y0: y0 + span, x0: x0 + span, None], a[y0: y0 + span, x0: x0 + span, :3], 58).astype(np.uint8)
    out = Image.new("RGB", ((crop.shape[1] * z + 8) * len(steps), crop.shape[0] * z + 14), (20, 20, 22))
    for i, P in enumerate(steps):
        im = Image.fromarray(crop).resize((crop.shape[1] * z, crop.shape[0] * z), Image.Resampling.NEAREST)
        d = ImageDraw.Draw(im)
        for b in track(prof[0], P)[0] + 1:
            if x0 < b < x0 + span:
                d.line([((b - x0) * z, 0), ((b - x0) * z, im.height)], fill=(0, 255, 255))
        for b in track(prof[1], P)[0] + 1:
            if y0 < b < y0 + span:
                d.line([(0, (b - y0) * z), (im.width, (b - y0) * z)], fill=(0, 255, 255))
        out.paste(im, (i * (im.width + 8), 14))
        ImageDraw.Draw(out).text((i * (im.width + 8) + 2, 1), f"step {P:.2f}", fill=(230, 230, 230))
    return out


def crops(a, mask, prof, step, pal, size=110, z=6):
    """The three busiest pieces of the source, enlarged, each above the same piece drawn back from the grid at the
    source's own size. The whole-figure preview is shrunk and hides what this shows: a twig that broke, two leaves that
    merged, a colour that went grey."""
    rgb, on, ox, oy = cells(a, mask, prof, step, True)
    g = np.where(dehalo(rgb, on), nearest(rgb, pal), -1)
    h, w = mask.shape
    back = np.where(g[..., None] >= 0, pal.astype(np.uint8)[np.maximum(g, 0)], 58).astype(np.uint8)[oy[:h]][:, ox[:w]]
    src = np.where(mask[..., None], a[..., :3], 58).astype(np.uint8)
    busy = ndi.uniform_filter((np.abs(np.diff(a[..., :3].astype(np.int32), axis=1, prepend=0)).sum(2) * mask).astype(np.float32), size)
    out = Image.new("RGB", ((size * z + 8) * 3, size * z * 2 + 8), (20, 20, 22))
    for i in range(3):
        y, x = np.unravel_index(np.argmax(busy), busy.shape)
        y0, x0 = int(np.clip(y - size // 2, 0, max(0, h - size))), int(np.clip(x - size // 2, 0, max(0, w - size)))
        busy[max(0, y0 - size // 2): y0 + size * 3 // 2, max(0, x0 - size // 2): x0 + size * 3 // 2] = -1  # the next piece is taken somewhere else
        for k, im in enumerate((src, back)):
            c = im[y0: y0 + size, x0: x0 + size]
            out.paste(Image.fromarray(c).resize((c.shape[1] * z, c.shape[0] * z), Image.Resampling.NEAREST), (i * (size * z + 8), k * (size * z + 8)))
    return out


def ruler(g, pal, z):
    h, w = g.shape
    rgb = np.full((h, w, 3), (58, 60, 66), np.uint8)
    rgb[g >= 0] = pal[g[g >= 0]]
    im = Image.fromarray(rgb).resize((w * z, h * z), Image.Resampling.NEAREST)
    out = Image.new("RGB", (w * z + 26, h * z + 14), (20, 20, 22))
    out.paste(im, (26, 14))
    d = ImageDraw.Draw(out)
    for x in range(0, w, 10):
        d.line([(26 + x * z, 9), (26 + x * z, 13)], fill=(150, 150, 190))
        d.text((27 + x * z, -1), str(x), fill=(220, 220, 220))
    for y in range(0, h, 10):
        d.line([(20, 14 + y * z), (25, 14 + y * z)], fill=(150, 150, 190))
        d.text((0, 9 + y * z), str(y), fill=(220, 220, 220))
    return out


def selftest():
    R = np.random.default_rng(3)
    g = np.zeros((48, 36), int)
    cols = R.integers(30, 230, (9, 3))
    for _ in range(400):  # small patches, so most cells differ from a neighbour
        y, x, h, w = R.integers(0, 46), R.integers(0, 34), R.integers(1, 5), R.integers(1, 5)
        g[y: y + h, x: x + w] = R.integers(0, 9)
    for factor in (8, 7.69):
        # hard cells with a soft border one or two source pixels wide, as an enlarged pixel drawing has
        big = Image.fromarray(cols[g].astype(np.uint8)).resize((round(36 * factor), round(48 * factor)), Image.Resampling.NEAREST).filter(ImageFilter.GaussianBlur(0.8))
        page = Image.new("RGBA", (big.width + 90, big.height + 70), (255, 255, 255, 255))
        page.paste(big, (41, 33))
        grids, pal, step, *_ = recover(np.asarray(page), colors=12)
        assert grids[0].shape == g.shape, f"x{factor}: grid {grids[0].shape}, expected {g.shape} (step {step:.2f})"
        same = (np.abs(pal[grids[0]] - cols[g]).sum(-1) < 40).mean()
        assert same > 0.98, f"x{factor}: only {same:.3f} of the cells came back"
        print(f"x{factor}: step {step:.2f}, {same:.1%} of {g.size} cells recovered")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image", nargs="?")
    ap.add_argument("--id")
    ap.add_argument("--out", default=".", help="work directory")
    ap.add_argument("--ppm", type=float, default=24, help="art pixels per metre of the target project")
    ap.add_argument("--colors", type=int, default=40)
    ap.add_argument("--step", type=float, default=0, help="source px per art px, when the detected one is wrong")
    ap.add_argument("--zoom", type=int, default=0)
    ap.add_argument("--sep", type=float, default=SEP, help="palette colours closer than this merge; raise it when flat areas speckle")
    ap.add_argument("--far", type=float, default=FAR, help="how far a cell may be from its palette colour before it earns its own; lower it when a small hue is lost")
    ap.add_argument("--chroma", type=float, default=CHROMA, help="weight of hue against light in the palette distance; raise it (3 to 5) when a warm grey or a moss turns olive")
    ap.add_argument("--keep", default="", help="comma list of #rrggbb forced into the palette: a minority hue the clustering drops")
    ap.add_argument("--uniform", action="store_true", help="cells of exactly --step, no borders followed: for a painting that is not on a lattice, to get a grid for its depth and normal maps only")
    ap.add_argument("--curve", action="store_true", help="print the rebuild error for steps 2 to 14 and stop: for when the step is in doubt")
    ap.add_argument("--selftest", action="store_true")
    o = ap.parse_args()
    globals()["SEP"], globals()["UNIFORM"], globals()["FAR"], globals()["CHROMA"] = o.sep, o.uniform, o.far, o.chroma
    KEEP.extend([int(h.strip()[1 + i: 3 + i], 16) for i in (0, 2, 4)] for h in o.keep.split(",") if h.strip())
    if o.selftest:
        return selftest()
    if not o.image or not o.id:
        ap.error("image and --id are required")

    a = np.asarray(Image.open(o.image).convert("RGBA"))
    grids, pal, step, boxes, others = recover(a, o.colors, o.step)
    if o.curve:
        steps = [2, 2.5, *np.arange(3, 14.5, 0.5)]
        err = curve(a, boxes, [profiles(a[s], m) for s, m in boxes], steps)
        print(f"{o.id}: rebuild error by step (detected {step:.2f}). The art pixel is the last step before the error climbs faster:")
        return print("  " + "  ".join(f"{p:g}:{e:.0f}" for p, e in zip(steps, err)))
    print(f"{o.id}: {step:.2f} source px per art px, {len(pal)} colours; "
          + "; ".join(f"figure {i} {g.shape[1]}x{g.shape[0]} px = {g.shape[0] / o.ppm:.2f} m tall at {o.ppm:g} px/m" for i, g in enumerate(grids))
          + f". Check {o.id}-cells.png: half and double of a step fit almost as well as the step itself"
          + (f". If the grid looks doubled or merged next to the source, try --step {' or '.join(f'{s:g}' for s in others)}" if others else ""))

    if (min(max(g.shape) for g in grids) < 24 or min(min(g.shape) for g in grids) < 12) and not o.step:
        print(f"{o.id}: SUSPICIOUS, a figure came out under 24 px (or under 12 px on its short side). The step is probably wrong: look at --curve, or enlarge the source and count the source pixels of one art pixel, then pass --step.")
    work = Path(o.out)
    out = work / "grids"
    out.mkdir(parents=True, exist_ok=True)
    for f in ("core.mjs", "figure.mjs", "wind.mjs"):
        if not (work / f).exists():
            shutil.copy(HERE / f, work / f)
    js = lambda g: "[\n" + "".join('  "' + "".join("." if v < 0 else CH[v] for v in r) + '",\n' for r in g) + "]"
    hexs = ", ".join(f'"#{int(r):02x}{int(g_):02x}{int(b):02x}"' for r, g_, b in pal)
    (out / f"{o.id}.mjs").write_text(
        f"// {Path(o.image).name}, one art pixel per cell ({step:.2f} source px), {o.ppm:g} px/m; made by recover.py\n"
        f"export const ppm = {o.ppm:g};\nexport const pal = [{hexs}];\nexport const figures = [\n" + ",\n".join(js(g) for g in grids) + "\n];\n", encoding="utf-8")

    z = o.zoom or max(2, 720 // max(g.shape[0] for g in grids))
    tiles = []
    for (s, m), g in zip(boxes, grids):
        ys, xs = np.nonzero(m)
        src = np.where(m[..., None], a[s][..., :3], 58).astype(np.uint8)[ys.min(): ys.max() + 1, xs.min(): xs.max() + 1]
        tiles += [Image.fromarray(src).resize((g.shape[1] * z, g.shape[0] * z), Image.Resampling.LANCZOS), ruler(g, pal.astype(np.uint8), z)]
    sheet = Image.new("RGB", (sum(t.width + 8 for t in tiles), max(t.height for t in tiles)), (20, 20, 22))
    x = 0
    for t in tiles:
        sheet.paste(t, (x, sheet.height - t.height))
        x += t.width + 8
    sheet.save(out / f"{o.id}.png")
    big = max(range(len(boxes)), key=lambda i: boxes[i][1].sum())
    s, m = boxes[big]
    overlay(a[s], m, profiles(a[s], m), [step / 2, step, step * 2]).save(out / f"{o.id}-cells.png")
    crops(a[s], m, profiles(a[s], m), step, pal).save(out / f"{o.id}-crops.png")


if __name__ == "__main__":
    main()
