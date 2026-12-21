"""NerdLab's app icon: nerdlab.svg -> assets/icons/nerdlab.ico.

The .ico is what build.rs embeds in the exe (window, taskbar, Start menu and the
Explorer's "Open with NerdLab"). It replaces upstream's file; if a merge
conflicts on it, keep ours (git checkout --ours) or run this again.

Needs Microsoft Edge (renders the SVG) and Pillow (packs the .ico).
Usage: python nerdlab/icon/generate.py
"""

import os
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SVG = HERE / "nerdlab.svg"
# A simpler drawing for the small sizes (taskbar, title bar), where the full scene turns into a blur.
SMALL_SVG = HERE / "nerdlab-small.svg"
SMALL_MAX = 48
ICO = ROOT / "assets" / "icons" / "nerdlab.ico"
# The pink twin the Kawaii pets layout shows (build.rs embeds it as icon 2; the app swaps the window's icon to it, and the
# sidebar's logo is the 136 px PNG): the same drawings on a light pink tile, in hot pink and plum.
KAWAII_ICO = ROOT / "assets" / "icons" / "nerdlab-kawaii.ico"
KAWAII_LOGO = ROOT / "defaults" / "mods" / "nerds-brand" / "nerdlab-logo-kawaii.png"
KAWAII_COLORS = {"#2A2F3A": "#FFEAF3", "#171A21": "#FFC3DA", "#E86A24": "#E8588F", "#F2E6DA": "#5B4372"}
SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]


def edge():
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")):
        if base and (path := Path(base) / "Microsoft/Edge/Application/msedge.exe").is_file():
            return path
    raise SystemExit("Microsoft Edge is needed to render the SVG")


def render(png, svg=SVG):
    with tempfile.TemporaryDirectory() as profile:
        subprocess.run([
            str(edge()), "--headless", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
            f"--user-data-dir={profile}", "--force-device-scale-factor=1", "--window-size=1024,1024",
            "--default-background-color=00000000", f"--screenshot={png}", svg.as_uri(),
        ], check=True, timeout=60)


def padded(svg, tmp):
    png = Path(tmp) / f"{svg.stem}.png"
    render(png, svg)
    big = Image.open(png).convert("RGBA")
    if big.size != (1024, 1024):
        raise SystemExit(f"unexpected render size {big.size}")
    # The margin upstream's icon has (24 of 256 px), so it sits like other taskbar icons.
    tile = big.crop((64, 64, 960, 960)).resize((832, 832), Image.LANCZOS)
    icon = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    icon.paste(tile, (96, 96))
    return icon


def recolored(svg, tmp):
    text = svg.read_text(encoding="utf-8")
    for old, new in KAWAII_COLORS.items():
        text = text.replace(old, new)
    path = Path(tmp) / f"{svg.stem}-kawaii.svg"
    path.write_text(text, encoding="utf-8")
    return path


def pack(ico, big, small):
    # Pillow uses an appended image as is when its size matches one of the icon's sizes.
    extra = [small.resize((s, s), Image.LANCZOS) for s in SIZES if s <= SMALL_MAX]
    big.save(ico, sizes=[(s, s) for s in SIZES], append_images=extra)
    print(f"wrote {ico.relative_to(ROOT)} ({', '.join(map(str, SIZES))} px)")


def main():
    with tempfile.TemporaryDirectory() as tmp:
        icon = padded(SVG, tmp)
        small = padded(SMALL_SVG, tmp) if SMALL_SVG.is_file() else icon
        pack(ICO, icon, small)
        icon.resize((256, 256), Image.LANCZOS).save(HERE / "nerdlab.png")
        pink = padded(recolored(SVG, tmp), tmp)
        pink_small = padded(recolored(SMALL_SVG, tmp), tmp) if SMALL_SVG.is_file() else pink
        pack(KAWAII_ICO, pink, pink_small)
        pink.resize((136, 136), Image.LANCZOS).save(KAWAII_LOGO)
        pink.resize((256, 256), Image.LANCZOS).save(HERE / "nerdlab-kawaii.png")


if __name__ == "__main__":
    main()
