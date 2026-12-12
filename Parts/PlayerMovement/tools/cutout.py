"""Turn a Meshy 2D character image (white background) into a game sprite.

Usage:  python hackathon/tools/cutout.py <input.png> <name> [neckY crotchY]
Writes  hackathon/client/public/sprites/<name>.png   (transparent, cropped, 320px tall)

With neckY and crotchY (pixel rows in the INPUT image: the bottom of the chin and
the point where the legs split) it also writes a cut-out rig for animation:
  <name>_head.png  <name>_body.png  <name>_legL.png  <name>_legR.png  <name>.rig.json
All parts share one canvas, so they line up when drawn at the same spot;
the json holds each part's pivot (0..1 of the canvas).

Only the white that touches the image border is removed, so white eye
highlights inside the outline stay.
"""
import json
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

TARGET_H = 320          # sprite height in px (shown at ~125px, so it stays sharp when zoomed)
WHITE = 228             # a pixel counts as background if all channels are above this...
MAX_SPREAD = 22         # ...and it is not coloured (max-min channel difference)
LEG_OVERLAP = 40        # legs reach this far up behind the body, so steps never open a gap


def is_bg(p):
    r, g, b = p[:3]
    return min(r, g, b) > WHITE and max(r, g, b) - min(r, g, b) < MAX_SPREAD


def silhouette(im: Image.Image) -> Image.Image:
    """Alpha mask: flood-fill the white background from every border pixel."""
    w, h = im.size
    px = im.load()
    bg = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    while q:
        x, y = q.popleft()
        i = y * w + x
        if bg[i] or not is_bg(px[x, y]):
            continue
        bg[i] = 1
        if x > 0: q.append((x - 1, y))
        if x < w - 1: q.append((x + 1, y))
        if y > 0: q.append((x, y - 1))
        if y < h - 1: q.append((x, y + 1))
    mask = Image.frombytes("L", (w, h), bytes(0 if b else 255 for b in bg))
    # shave the light halo left between outline and background, then soften the edge
    return mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))


def region(size, polys) -> Image.Image:
    m = Image.new("L", size, 0)
    d = ImageDraw.Draw(m)
    for p in polys:
        d.polygon(p, fill=255)
    return m


def main(src: str, name: str, neck_y: int | None = None, crotch_y: int | None = None):
    im = Image.open(src).convert("RGBA")
    w, h = im.size
    alpha = silhouette(im)
    bbox = alpha.point(lambda a: 255 if a > 8 else 0).getbbox()
    scale = TARGET_H / (bbox[3] - bbox[1])
    out_dir = Path(__file__).resolve().parents[1] / "client" / "public" / "sprites"
    out_dir.mkdir(parents=True, exist_ok=True)

    def finish(layer_mask: Image.Image, path: Path):
        part = im.copy()
        part.putalpha(ImageChops.multiply(alpha, layer_mask))
        part = part.crop(bbox)
        part = part.resize((round(part.width * scale), TARGET_H), Image.LANCZOS)
        part.save(path, optimize=True)
        return part.size

    full = Image.new("L", (w, h), 255)
    size = finish(full, out_dir / f"{name}.png")
    print(f"wrote {name}.png {size}")
    if neck_y is None or crotch_y is None:
        return

    # find the middle of the legs: the centre of the silhouette just below the crotch
    row = [x for x in range(w) if alpha.getpixel((x, min(h - 1, crotch_y + 40))) > 128]
    mid_x = (row[0] + row[-1]) // 2 if row else w // 2
    leg_l_x = (row[0] + mid_x) // 2 if row else mid_x - 60
    leg_r_x = (mid_x + row[-1]) // 2 if row else mid_x + 60

    # legs only span the leg columns, so cape tips etc. beside the legs stay on the body
    # (widest point of legs + boots below the crotch: boots are often wider than the legs)
    below = alpha.crop((0, min(h - 1, crotch_y + 40), w, h)).point(lambda a: 255 if a > 8 else 0).getbbox()
    lx0 = (below[0] - 12) if below else 0
    rx1 = (below[2] + 12) if below else w
    top = crotch_y - LEG_OVERLAP
    head = region((w, h), [[(0, 0), (w, 0), (w, neck_y), (0, neck_y)]])
    # narrow at the hips (hands often hang beside them), wide from the boots down
    ul = (row[0] - 6) if row else lx0
    ur = (row[-1] + 6) if row else rx1
    y1, y2 = crotch_y + 70, crotch_y + 80
    leg_l_poly = [(ul, top), (mid_x, top), (mid_x, h), (lx0, h), (lx0, y2), (ul, y1)]
    leg_r_poly = [(mid_x, top), (ur, top), (ur, y1), (rx1, y2), (rx1, h), (mid_x, h)]
    leg_l = region((w, h), [leg_l_poly])
    leg_r = region((w, h), [leg_r_poly])
    below_crotch = region((w, h), [[(ul, crotch_y), (ur, crotch_y), (ur, y1), (rx1, y2), (rx1, h),
                                    (lx0, h), (lx0, y2), (ul, y1)]])
    body = ImageChops.subtract(region((w, h), [[(0, neck_y), (w, neck_y), (w, h), (0, h)]]), below_crotch)

    for part_name, m in (("head", head), ("body", body), ("legL", leg_l), ("legR", leg_r)):
        finish(m, out_dir / f"{name}_{part_name}.png")

    def pivot(x, y):  # input-image px -> 0..1 of the cropped canvas
        return [round((x - bbox[0]) / (bbox[2] - bbox[0]), 4), round((y - bbox[1]) / (bbox[3] - bbox[1]), 4)]

    rig = {
        "head": pivot(mid_x, neck_y),
        "legL": pivot(leg_l_x, crotch_y),
        "legR": pivot(leg_r_x, crotch_y),
    }
    (out_dir / f"{name}.rig.json").write_text(json.dumps(rig, indent=2))
    print(f"wrote rig parts + {name}.rig.json {rig}")


if __name__ == "__main__":
    if len(sys.argv) not in (3, 5):
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2], *(int(a) for a in sys.argv[3:5]))
