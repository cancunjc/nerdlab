"""The installer's pictures, from the app's own logo and mascot:
nerdlab/icon/nerdlab.png + defaults/icons/nerdlab-mascot.png -> nerdlab/installer/images/*.bmp.

side-*.bmp is the tall picture of the first and last pages; logo-*.bmp the small one on the others.
One file per display scale (100, 150 and 200 %); Inno Setup picks the closest. Run it again if the logo or
the mascot changes. Needs Pillow and Segoe UI (Windows).
Usage: python nerdlab/installer/generate-images.py
"""

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = HERE / "images"
LOGO = Image.open(ROOT / "nerdlab/icon/nerdlab.png").convert("RGBA")
MASCOT = Image.open(ROOT / "defaults/icons/nerdlab-mascot.png").convert("RGBA")
FONT = Path(os.environ["WINDIR"]) / "Fonts" / "segoeuib.ttf"
# The logo tile's gradient and orange (nerdlab/icon/nerdlab.svg).
TOP, BOTTOM, ORANGE = (0x2A, 0x2F, 0x3A), (0x17, 0x1A, 0x21), (0xE8, 0x6A, 0x24)
SIDE = {100: (164, 314), 150: (246, 459), 200: (328, 604)}
SMALL = {100: 55, 150: 83, 200: 110}


def fit(image, width):
    return image.resize((width, round(image.height * width / image.width)), Image.LANCZOS)


def side(w, h):
    img = Image.new("RGB", (w, h))
    draw = ImageDraw.Draw(img)
    for y in range(h):
        k = y / (h - 1)
        draw.line([(0, y), (w, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(TOP, BOTTOM)))
    # An orange glow behind the mascot, which stands on the bottom edge.
    glow = Image.new("L", (w, h), 0)
    ImageDraw.Draw(glow).ellipse([w * 0.08, h * 0.45, w * 0.92, h * 0.98], fill=95)
    img.paste(ORANGE, (0, 0), glow.filter(ImageFilter.GaussianBlur(w * 0.14)))
    mascot = fit(MASCOT, round(w * 0.86))
    img.paste(mascot, ((w - mascot.width) // 2, h - mascot.height - round(h * 0.03)), mascot)
    logo = fit(LOGO, round(w * 0.42))
    img.paste(logo, ((w - logo.width) // 2, round(h * 0.03)), logo)
    font = ImageFont.truetype(str(FONT), round(w * 0.15))
    left, y = (w - draw.textlength("NerdLab", font)) / 2, h * 0.255
    draw.text((left, y), "Nerd", font=font, fill="white")
    draw.text((left + draw.textlength("Nerd", font), y), "Lab", font=font, fill=ORANGE)
    return img


def small(size):
    img = Image.new("RGB", (size, size), "white")
    # Without the icon's transparent margin (24 of 256 px).
    logo = LOGO.crop((24, 24, 232, 232)).resize((size, size), Image.LANCZOS)
    img.paste(logo, (0, 0), logo)
    return img


OUT.mkdir(exist_ok=True)
for scale, size in SIDE.items():
    side(*size).save(OUT / f"side-{scale}.bmp")
for scale, size in SMALL.items():
    small(size).save(OUT / f"logo-{scale}.bmp")
