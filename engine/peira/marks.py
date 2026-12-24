"""Finding what the person's pen added: line the screenshot up with the clean page and look at what is extra.

Also used the other way round, to recognise pages that have no words (scans, handwriting, figures)."""
from __future__ import annotations
from dataclasses import dataclass, field
import cv2
import numpy as np
from PIL import Image

WIDTH = 1200


def arr(im: Image.Image, width: int | None = None) -> np.ndarray:
    if width and im.width != width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    return cv2.cvtColor(np.asarray(im.convert("RGB")), cv2.COLOR_RGB2BGR)


def align(page: np.ndarray, shot: np.ndarray) -> tuple[np.ndarray | None, int]:
    """The transform from page to screenshot (shift and scale only: a screenshot never tilts), and how many points agree."""
    orb = cv2.ORB_create(4000, fastThreshold=7)
    kp, dp = orb.detectAndCompute(cv2.cvtColor(page, cv2.COLOR_BGR2GRAY), None)
    ks, ds = orb.detectAndCompute(cv2.cvtColor(shot, cv2.COLOR_BGR2GRAY), None)
    if dp is None or ds is None or len(kp) < 20 or len(ks) < 20:
        return None, 0
    good = [a for a, *b in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(ds, dp, k=2) if b and a.distance < 0.78 * b[0].distance]
    if len(good) < 12:
        return None, len(good)
    src = np.float32([kp[g.trainIdx].pt for g in good]); dst = np.float32([ks[g.queryIdx].pt for g in good])
    M, ok = cv2.estimateAffinePartial2D(src, dst, ransacReprojThreshold=3)
    if M is None:
        return None, 0
    s, turn = float(np.hypot(M[0, 0], M[1, 0])), abs(float(np.arctan2(M[1, 0], M[0, 0])))
    if not 0.2 < s < 5 or turn > 0.02:
        return None, 0
    return M, int(ok.sum())


@dataclass
class Marks:
    lines: list[str] = field(default_factory=list)
    writing: bool = False


def find(page_im: Image.Image, shot_im: Image.Image, page_words: list[tuple[str, tuple]], dark: bool = False) -> Marks:
    """`page_words` in pixels of a page WIDTH wide."""
    page, shot = arr(page_im, WIDTH), arr(shot_im, WIDTH)
    M, n = align(page, 255 - shot if dark else shot)
    if M is None or n < 25:
        return Marks()
    s = float(np.hypot(M[0, 0], M[1, 0])); h, w = page.shape[:2]
    # Bring the screenshot onto the page's own grid.
    back = cv2.warpAffine(shot, cv2.invertAffineTransform(M), (w, h), flags=cv2.INTER_AREA if s > 1 else cv2.INTER_LINEAR, borderValue=(255, 255, 255) if not dark else (0, 0, 0))
    seen = cv2.warpAffine(np.full(shot.shape[:2], 255, np.uint8), cv2.invertAffineTransform(M), (w, h)) > 0
    seen = cv2.erode(seen.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    hsv, hp = cv2.cvtColor(back, cv2.COLOR_BGR2HSV), cv2.cvtColor(page, cv2.COLOR_BGR2HSV)
    colour = (hsv[..., 1] > 55) & (hsv[..., 2] > 70) & (cv2.dilate(hp[..., 1], np.ones((5, 5), np.uint8)) < 45)
    gb, gp = cv2.cvtColor(back, cv2.COLOR_BGR2GRAY), cv2.cvtColor(page, cv2.COLOR_BGR2GRAY)
    ink = (gb < 110) & (cv2.erode(gp, np.ones((7, 7), np.uint8)) > 190) if not dark else (gb > 150) & (cv2.erode(gp, np.ones((7, 7), np.uint8)) > 190)
    extra = ((colour | ink) & seen).astype(np.uint8)
    extra = cv2.morphologyEx(extra, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    extra = cv2.morphologyEx(extra, cv2.MORPH_CLOSE, np.ones((5, 25), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(extra, connectivity=8)
    if not page_words:
        return Marks([], bool(sum(st[4] > 200 for st in stats[1:])))
    heights = sorted(b[3] - b[1] for _, b in page_words); lh = max(8.0, heights[len(heights) // 2])
    out = Marks(); hit: dict[int, None] = {}
    for x, y, cw, ch, area in stats[1:count]:
        if area < lh * 3:
            continue
        fill = area / (cw * ch)
        if cw > 2.2 * lh and ch < 0.75 * lh:                       # underline (or a line struck through)
            band = (y - 1.25 * lh, y + 0.35 * ch)
        elif cw > 1.5 * lh and ch >= 0.55 * lh and fill > 0.42 and (cw > 1.8 * ch or ch > 1.6 * lh):   # highlighter, one line or several
            band = (y, y + ch)
        elif cw > 3 * lh and ch > 1.2 * lh and fill < 0.35 and ring(extra[y:y + ch, x:x + cw]):     # circled or boxed
            band = (y, y + ch)
        else:
            if area > lh * 8: out.writing = True
            continue
        for i, (_, b) in enumerate(page_words):
            mid = (b[1] + b[3]) / 2; inside = min(b[2], x + cw) - max(b[0], x)
            if band[0] <= mid <= band[1] and inside > 0.45 * (b[2] - b[0]):
                hit[i] = None
    run: list[int] = []
    for i in sorted(hit) + [10 ** 9]:
        if run and i > run[-1] + 1:
            t = " ".join(page_words[k][0] for k in run).strip()
            if len(t) > 2: out.lines.append(t)
            run = []
        run.append(i)
    return out


def ring(m: np.ndarray) -> bool:
    """Does the stroke go round something? Its left, right, top and bottom edges are all touched."""
    h, w = m.shape; a, b = max(2, h // 5), max(2, w // 5)
    return bool(m[:a].any(0).mean() > 0.4 and m[-a:].any(0).mean() > 0.4 and m[:, :b].any(1).mean() > 0.4 and m[:, -b:].any(1).mean() > 0.4)
