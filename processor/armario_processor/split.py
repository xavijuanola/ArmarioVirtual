"""Several garments laid out in one photo -> one crop per garment (each then goes through /process as usual).

Background removal gives one foreground mask; separate blobs are separate garments. Blobs closer than a small
gap are joined first, so a pair of shoes or a garment with a gap in the mask stays one item. Garments that touch
each other come out as one crop (the user can take that one again on its own).
"""
import io

import numpy as np
from PIL import Image, ImageOps
from scipy import ndimage

WORK_PX = 768  # mask resolution: plenty to tell garments apart
JOIN_GAP = 0.025  # blobs closer than this (fraction of the longest side) are one garment
MIN_AREA = 0.01  # ignore blobs below this share of the photo (crumbs, shadows)
MIN_OF_LARGEST = 0.08  # ...or much smaller than the biggest garment (a label, a button)
PAD = 0.06  # crop margin, fraction of the crop's own size
MAX_ITEMS = 8


def split_garments(photo: bytes, remove_background) -> list[tuple[bytes, tuple[float, float, float, float]]]:
    """JPEG crops of the original photo (background kept) + their box as fractions (x0, y0, x1, y1), reading order.
    A photo with a single garment returns one crop: the whole photo."""
    img = ImageOps.exif_transpose(Image.open(io.BytesIO(photo))).convert("RGB")
    w, h = img.size
    scale = WORK_PX / max(w, h)
    small = img.resize((max(1, round(w * scale)), max(1, round(h * scale))))
    mask = np.asarray(remove_background(small))[:, :, 3] > 128
    joined = ndimage.binary_dilation(mask, iterations=max(1, round(JOIN_GAP * WORK_PX / 2)))
    labels, n = ndimage.label(joined)
    if n == 0:
        return [(_jpeg(img), (0.0, 0.0, 1.0, 1.0))]
    areas = ndimage.sum(mask, labels, index=range(1, n + 1))
    keep = [k + 1 for k, a in enumerate(areas) if a >= MIN_AREA * mask.size and a >= MIN_OF_LARGEST * max(areas)]
    if len(keep) <= 1:
        return [(_jpeg(img), (0.0, 0.0, 1.0, 1.0))]

    sh, sw = mask.shape
    boxes = []
    for lab in keep:
        ys, xs = np.nonzero(mask & (labels == lab))
        x0, x1, y0, y1 = xs.min() / sw, (xs.max() + 1) / sw, ys.min() / sh, (ys.max() + 1) / sh
        px, py = PAD * (x1 - x0), PAD * (y1 - y0)
        boxes.append((max(0.0, x0 - px), max(0.0, y0 - py), min(1.0, x1 + px), min(1.0, y1 + py)))
    # Reading order: rows from top to bottom (a row = boxes whose vertical centers are close), then left to right.
    boxes.sort(key=lambda b: (round((b[1] + b[3]) / 2 * 4), b[0]))
    out = []
    for b in boxes[:MAX_ITEMS]:
        crop = img.crop((round(b[0] * w), round(b[1] * h), round(b[2] * w), round(b[3] * h)))
        out.append((_jpeg(crop), tuple(float(round(v, 4)) for v in b)))
    return out


def _jpeg(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=92)
    return buf.getvalue()
