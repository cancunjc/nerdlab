"""NerdLab's app icon: the mascot on a navy tile, from defaults/icons/nerdlab-mascot.png.

Writes assets/icons/nerdlab.icns (macOS) and nerdlab.ico (embedded by build.rs: window, taskbar, Start menu, the Explorer's "Open with NerdLab"
and the installer) and every other copy of the logo. Sizes of 64 px and up show the whole mascot; 48 px and below, where
the figure turns into a blur, a close-up of its head.

The Kawaii pets layout has a pink twin (build.rs embeds it as icon 2; the app swaps the window's icon to it): the same
drawings on a light pink tile, with the mascot's orange turned hot pink and its navy plum.

Needs Pillow. Usage: python nerdlab/icon/generate.py
The installer's pictures are made from these: run nerdlab/installer/generate-images.py afterwards.
"""

import colorsys
from pathlib import Path

from PIL import Image, ImageDraw

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
MASCOT = ROOT / "defaults" / "icons" / "nerdlab-mascot.png"
ICONS = ROOT / "assets" / "icons"
BRAND = ROOT / "defaults" / "mods" / "nerds-brand"
WELCOME = ROOT / "defaults" / "frame" / "welcome" / "nerdlab.png"
SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
SMALL_MAX = 48
# The head in the mascot's drawing: pompom to collar, without the raised hand and the coffee's steam.
HEAD = (52, 8, 344, 345)
# (top, bottom) of each tile.
NAVY = ((0x11, 0x1B, 0x32), (0x11, 0x1B, 0x32))
PINK = ((0xFF, 0xEA, 0xF3), (0xFF, 0xC3, 0xDA))
CANVAS = 1024


def tile(art, colors, margin, fill):
    """A rounded tile `margin` px inside the canvas, with `art` centred at `fill` of its height (or width)."""
    side = CANVAS - 2 * margin
    top, bottom = colors
    ground = Image.new("RGBA", (side, side))
    draw = ImageDraw.Draw(ground)
    for y in range(side):
        k = y / (side - 1)
        draw.line([(0, y), (side, y)], fill=tuple(round(a + (b - a) * k) for a, b in zip(top, bottom)) + (255,))
    scale = fill * side / max(art.size)
    art = art.resize((round(art.width * scale), round(art.height * scale)), Image.LANCZOS)
    ground.alpha_composite(art, ((side - art.width) // 2, (side - art.height) // 2))
    mask = Image.new("L", (side * 4, side * 4), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, side * 4 - 1, side * 4 - 1], radius=side * 4 * 0.22, fill=255)
    ground.putalpha(mask.resize((side, side), Image.LANCZOS))
    icon = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    icon.paste(ground, (margin, margin))
    return icon


def pink(mascot):
    """The mascot with its orange turned hot pink and its navy plum; skin, coffee and ink stay."""
    out = mascot.copy()
    pixels = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = pixels[x, y]
            if not a:
                continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if 4 <= h * 360 <= 35 and s > 0.6 and v > 0.45:
                h, s = 338 / 360, s * 0.72
            elif 195 <= h * 360 <= 255 and s > 0.15 and v < 0.5:
                h, v = 265 / 360, v * 1.35
            else:
                continue
            r, g, b = colorsys.hsv_to_rgb(h, s, min(v, 1))
            pixels[x, y] = (round(r * 255), round(g * 255), round(b * 255), a)
    return out


def drawings(mascot, colors):
    """(the whole mascot for the large sizes, the head for the small ones)."""
    # 96 of 1024 is the margin upstream's icon has, so it sits like other taskbar icons; small sizes need the room.
    big = tile(mascot.crop(mascot.getbbox()), colors, 96, 0.9)
    small = tile(mascot.crop(HEAD), colors, 32, 0.94)
    return big, small


def pack(ico, big, small):
    # Pillow uses an appended image as is when its size matches one of the icon's sizes.
    extra = [small.resize((s, s), Image.LANCZOS) for s in SIZES if s <= SMALL_MAX]
    big.save(ico, sizes=[(s, s) for s in SIZES], append_images=extra)
    print(f"wrote {ico.relative_to(ROOT)} ({', '.join(map(str, SIZES))} px)")


def save(image, size, path):
    image.resize((size, size), Image.LANCZOS).save(path)
    print(f"wrote {path.relative_to(ROOT)} ({size} px)")


def main():
    mascot = Image.open(MASCOT).convert("RGBA")
    big, small = drawings(mascot, NAVY)
    pack(ICONS / "nerdlab.ico", big, small)
    big.save(ICONS / "nerdlab.icns")  # the macOS app's icon
    save(big, 256, HERE / "nerdlab.png")
    save(big, 512, HERE / "nerdlab-512.png")  # Linux launchers
    # The sidebar and the welcome screens draw it at 24 to 34 px: the head.
    save(small, 136, BRAND / "nerdlab-logo.png")
    save(small, 136, WELCOME)
    big, small = drawings(pink(mascot), PINK)
    pack(ICONS / "nerdlab-kawaii.ico", big, small)
    save(big, 256, HERE / "nerdlab-kawaii.png")
    save(small, 136, BRAND / "nerdlab-logo-kawaii.png")


if __name__ == "__main__":
    main()
