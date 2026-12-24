"""Reading words from a picture, with Tesseract, on this computer."""
from __future__ import annotations
import io, os, shutil, subprocess
import numpy as np
from PIL import Image, ImageOps


class NoReader(RuntimeError):
    pass


def open_picture(data: bytes) -> Image.Image:
    im = Image.open(io.BytesIO(data))
    im.draft("RGB", (4000, 4000))
    return ImageOps.exif_transpose(im).convert("RGB")


def is_dark(im: Image.Image) -> bool:
    return float(np.median(np.asarray(im.convert("L").resize((200, 200))))) < 95


def read(im: Image.Image, lang: str = "eng") -> str:
    exe = shutil.which("tesseract")
    if not exe:
        raise NoReader("Tesseract isn't installed, so pictures can't be read. Install it with: sudo pacman -S tesseract tesseract-data-eng")
    g = im.convert("L")
    if is_dark(im):
        g = ImageOps.invert(g)
    w = g.width  # Tesseract does best with letters about 30 px tall; a full page needs roughly 1800 px across
    if w < 1700:
        g = g.resize((round(w * min(2.5, 1800 / w)), round(g.height * min(2.5, 1800 / w))), Image.LANCZOS)
    elif w > 2600:
        g = g.resize((2200, round(g.height * 2200 / w)), Image.LANCZOS)
    buf = io.BytesIO(); g.save(buf, "PNG", compress_level=1)
    r = subprocess.run([exe, "stdin", "stdout", "-l", lang, "--psm", "3"], input=buf.getvalue(), capture_output=True, timeout=90,
                       env={**os.environ, "OMP_THREAD_LIMIT": "2"})
    if r.returncode:
        raise NoReader(r.stderr.decode(errors="ignore").strip()[:300])
    return r.stdout.decode("utf8", "ignore")
