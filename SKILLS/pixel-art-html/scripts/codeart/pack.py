"""python pack.py <out>/<id> [zoom]

Turns the frames render.mjs wrote into what people and engines read, one set per clip:
  <clip>.gif          the motion, enlarged, over a dark ground
  <clip>-frames.png   three frames, large: judge the pixels here
  <clip>-strip.png    eight frames in a row: judge the motion here
  <clip>-sheet.png    transparent sprite sheet at 1x, with <clip>-sheet.json (frame size, columns, fps, loop, pivot, ppm)
When render.mjs ran with --normals (there are <clip>-n.bin and <clip>-d.bin):
  <clip>-sheet-n.png  the normals of every frame, the same layout as the sheet (R +x right, G +y up, B to the viewer)
  <clip>-sheet-d.png  the depth of every frame as a grey: black the picture's plane, white `depthRange` px to the viewer
  <clip>-n.png        three frames, large: the colour, its normals and its depth
  <clip>-lit.gif      the motion under a soft light that goes once round it, in six bands, with the shadows the depth
                      casts on itself: judge the maps here
Needs numpy and Pillow.
"""
import os

for _v in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ.setdefault(_v, "1")  # numpy's maths library reserves memory for every core at start-up (1.6 GB on 24 cores, measured) and this script gains nothing from it
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

BG = (38, 40, 44)


def over(fr, z):
    a = fr[..., 3:4].astype(np.float32) / 255
    rgb = (fr[..., :3] * a + np.array(BG) * (1 - a)).astype(np.uint8)
    return Image.fromarray(rgb).resize((fr.shape[1] * z, fr.shape[0] * z), Image.Resampling.NEAREST)


def row(fr, picks, z):
    im = Image.new("RGB", (fr.shape[2] * z * len(picks), fr.shape[1] * z), BG)
    for i, k in enumerate(picks):
        im.paste(over(fr[k], z), (i * fr.shape[2] * z, 0))
    return im


def lit(fr, nr, turn, dp=None, rng=48, bands=6):
    """The frame under one light at angle `turn` (0 to 1, anticlockwise from the right), a little in front of the picture.
    With the depth `dp`, what stands nearer the light and higher throws its shadow on what is behind it."""
    a = 2 * np.pi * turn
    l = np.array([np.cos(a) * 0.8, np.sin(a) * 0.8, 0.6]) / np.hypot(0.8, 0.6)
    d = np.clip((nr[..., :3].astype(np.float32) / 127.5 - 1) @ l, 0, 1)
    if dp is not None:
        H = np.pad(dp[..., 0].astype(np.float32) / 255 * rng, 16)
        hh, ww = d.shape
        for k in range(1, 15):  # a ray toward the light rises 0.75 px for each px it travels
            dy, dx = -round(k * np.sin(a)), round(k * np.cos(a))
            d = np.where(H[16 + dy:16 + dy + hh, 16 + dx:16 + dx + ww] > H[16:-16, 16:-16] + 0.75 * k + 1, d * 0.8 if k > 2 else d * 0.92, d)
    d = np.minimum(np.floor(d * bands) / (bands - 1), 1)  # bands: smooth shading breaks a pixel drawing's palette
    out = fr.copy()
    out[..., :3] = np.clip(fr[..., :3] * (0.62 + 0.62 * d[..., None]), 0, 255)  # a soft light over plenty of ambient: the drawing stays the drawing
    h, w = d.shape
    y, x = round((h - 1) / 2 - np.sin(a) * (h / 2 - 2)), round((w - 1) / 2 + np.cos(a) * (w / 2 - 2))
    out[max(0, y - 1):y + 1, max(0, x - 1):x + 1] = (255, 236, 170, 255)  # where the light is
    return out


def sheet_of(fr, cols):
    n, h, w = fr.shape[:3]
    sheet = Image.new("RGBA", (cols * w, -(-n // cols) * h))
    for i, f in enumerate(fr):
        sheet.paste(Image.fromarray(f), ((i % cols) * w, (i // cols) * h))
    return sheet


def save_preview(path, images, fps, loop):
    # GIF delays use centiseconds. Round each boundary so a fractional delay never accumulates drift.
    ticks = [round(i * 100 / fps) for i in range(len(images) + 1)]
    delays = [10 * (end - start) for start, end in zip(ticks, ticks[1:])]
    options = {"loop": 0} if loop else {}
    images[0].save(path, save_all=True, append_images=images[1:], duration=delays, disposal=1, **options)


def main():
    d = Path(sys.argv[1])
    for j in sorted(d.glob("*.json")):
        m = json.loads(j.read_text())
        if "frames" not in m or "columns" in m:
            continue
        w, h, n, clip = m["w"], m["h"], m["frames"], m["clip"]
        fr = np.frombuffer((d / f"{clip}.bin").read_bytes(), np.uint8).reshape(n, h, w, 4)
        z = int(sys.argv[2]) if len(sys.argv) > 2 else max(2, min(6, 560 // h))
        ims = [over(f, z) for f in fr]
        save_preview(d / f"{clip}.gif", ims, m["fps"], m["loop"])
        row(fr, [i * n // 3 for i in range(3)], max(2, min(8, 900 // h, 1900 // (w * 3)))).save(d / f"{clip}-frames.png")
        row(fr, [i * n // 8 for i in range(8)], max(1, min(z, 1900 // (w * 8)))).save(d / f"{clip}-strip.png")
        cols = int(np.ceil(np.sqrt(n)))
        sheet = sheet_of(fr, cols)
        sheet.save(d / f"{clip}-sheet.png")
        info = {"image": f"{clip}-sheet.png", "frame": [w, h], "columns": cols, "frames": n, "fps": m["fps"], "loop": m["loop"], "pivot": m.get("pivot"), "ppm": m.get("ppm")}
        nbin = d / f"{clip}-n.bin"
        if m["normals"]:
            nr = np.frombuffer(nbin.read_bytes(), np.uint8).reshape(n, h, w, 4)
            sheet_of(nr, cols).save(d / f"{clip}-sheet-n.png")
            info["normals"] = f"{clip}-sheet-n.png"
            picks, zf = [i * n // 3 for i in range(3)], max(2, min(6, 450 // h, 1900 // (w * 3)))
            dbin, dr = d / f"{clip}-d.bin", None
            if dbin.exists():
                dr = np.frombuffer(dbin.read_bytes(), np.uint8).reshape(n, h, w, 4)
                sheet_of(dr, cols).save(d / f"{clip}-sheet-d.png")
                info["depth"], info["depthRange"] = f"{clip}-sheet-d.png", m.get("depthRange", 48)
            zf = max(1, min(zf, 900 // (h * 3)))
            both = Image.new("RGB", (w * zf * 3, h * zf * (3 if dr is not None else 2)), BG)
            both.paste(row(fr, picks, zf), (0, 0))
            both.paste(row(nr, picks, zf), (0, h * zf))
            if dr is not None:
                seen = dr.copy()  # stretched to the eye; the sheet keeps the true greys
                seen[..., :3] = np.clip(dr[..., :3].astype(np.float32) * (255 / max(1, int(dr[..., 0].max()))), 0, 255)
                both.paste(row(seen, picks, zf), (0, 2 * h * zf))
            both.save(d / f"{clip}-n.png")
            turns = n if n > 1 else 36  # a still gets the light going round it all the same
            ls = [over(lit(fr[i % n], nr[i % n], i / turns, None if dr is None else dr[i % n], m.get("depthRange", 48)), z) for i in range(turns)]
            save_preview(d / f"{clip}-lit.gif", ls, m["fps"] if n > 1 else 12.5, n == 1 or m["loop"])
        (d / f"{clip}-sheet.json").write_text(json.dumps(info))
        print(f"{d.name}/{clip}: gif x{z}, sheet {sheet.size[0]}x{sheet.size[1]} ({cols} columns){', normals' if m["normals"] else ''}")


if __name__ == "__main__":
    main()
