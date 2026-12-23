"""Measures each Huggy drawing and writes src/domain/huggy-badge-fit.json.

For every drawing: the smallest circle that holds ALL its visible pixels. The
width makes that circle 0.365 of the badge (a little less for bulky drawings,
which look bigger than airy ones at the same reach) and the offset moves its centre to
the badge's centre; src/design/medal-svg.ts then scales it up a little, so the
Huggy fills the flat field of the coin.
Run from the repo root after a drawing changes:  python3 scripts/huggy-badge-fit.py
"""
import json

import numpy as np
from PIL import Image

WELL = 0.365
SIDE = 320
# Share of the circle a drawing may cover before it starts to look oversized.
BULK = 0.6


def enclosing_circle(pts):
    """Smallest enclosing circle, by walking towards the farthest point with a shrinking step."""
    c = (pts.min(0) + pts.max(0)) / 2
    step = 0.5
    for _ in range(20000):
        d = np.hypot(*(pts - c).T)
        c = c + (pts[d.argmax()] - c) * step
        step *= 0.999
    return c, np.hypot(*(pts - c).T).max()


ids = json.load(open("src/domain/huggy-manifest.json"))
fit = {}
for i in ids:
    im = np.array(Image.open(f"public/images/huggies/2026/{i}.webp").convert("RGBA").resize((SIDE, SIDE)))
    solid = im[:, :, 3] > 24
    # Only the outline matters: the first and last visible pixel of every row and column.
    pts = set()
    for y in np.nonzero(solid.any(1))[0]:
        xs = np.nonzero(solid[y])[0]
        pts |= {(xs[0], y), (xs[-1] + 1, y)}
    for x in np.nonzero(solid.any(0))[0]:
        ys = np.nonzero(solid[:, x])[0]
        pts |= {(x, ys[0]), (x, ys[-1] + 1)}
    (cx, cy), r = enclosing_circle(np.array(sorted(pts), float))
    bulk = solid.sum() / (np.pi * r * r)
    w = WELL * SIDE / r * min(1, (BULK / bulk) ** 0.8)
    if bulk > BULK - 0.04:
        print(f"{i:22} covers {bulk:.2f} scale {min(1, (BULK / bulk) ** 0.8):.3f}")
    fit[i] = {"w": round(w, 3), "x": round(-(cx / SIDE - 0.5) * w, 3), "y": round(-(cy / SIDE - 0.5) * w, 3)}
json.dump(fit, open("src/domain/huggy-badge-fit.json", "w"), indent=1, sort_keys=True)
