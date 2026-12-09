"""NerdLab's app icon: nerdlab.svg -> assets/icons/herdr-app.ico.

The .ico is what build.rs embeds in the exe (window, taskbar, Start menu and the
Explorer's "Abrir con NerdLab"). It replaces upstream's file; if a merge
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
ICO = ROOT / "assets" / "icons" / "herdr-app.ico"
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


def main():
    with tempfile.TemporaryDirectory() as tmp:
        icon = padded(SVG, tmp)
        small = padded(SMALL_SVG, tmp) if SMALL_SVG.is_file() else icon
        # Pillow uses an appended image as is when its size matches one of the icon's sizes.
        extra = [small.resize((s, s), Image.LANCZOS) for s in SIZES if s <= SMALL_MAX]
        icon.save(ICO, sizes=[(s, s) for s in SIZES], append_images=extra)
        icon.resize((256, 256), Image.LANCZOS).save(HERE / "nerdlab.png")
    print(f"wrote {ICO.relative_to(ROOT)} ({', '.join(map(str, SIZES))} px)")


if __name__ == "__main__":
    main()
