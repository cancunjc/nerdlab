#!/bin/bash
# Packs the Linux build (run on Linux, after `cargo build --release --locked`):
#   dist/NerdLab-linux-x86_64.deb      Ubuntu 22.04+, Debian 12+ and relatives
#   dist/NerdLab-linux-x86_64.tar.gz   any other distro: unpack and run ./install.sh
# and their .sha256. herdr-core isn't inside: the app offers to install it on the
# first start (its own installer, into ~/.local/bin). Used by nerdlab-unix.yml.
set -euo pipefail
[[ $(uname -s) == Linux ]] || { echo 'build-linux.sh runs on Linux.' >&2; exit 1; }
cd "$(dirname "$0")/../.."

version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
bin=target/release/nerdlab
case "$(uname -m)" in
  x86_64) arch=x86_64 deb_arch=amd64 ;;
  aarch64) arch=aarch64 deb_arch=arm64 ;;
  *) echo "unsupported CPU $(uname -m)" >&2; exit 1 ;;
esac
out="$PWD/dist"
name="NerdLab-linux-$arch"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$out"

desktop() {
  cat <<DESKTOP
[Desktop Entry]
Type=Application
Name=NerdLab
Comment=Your terminals and AI coding agents, in one lab
Exec=$1
Icon=nerdlab
Terminal=false
Categories=Development;TerminalEmulator;
StartupWMClass=nerdlab
DESKTOP
}

# ---- tar.gz
dir="$work/tar/nerdlab"
mkdir -p "$dir"
install -m 755 "$bin" "$dir/nerdlab"
install -m 755 nerdlab/installer/install.sh "$dir/install.sh"
install -m 644 nerdlab/icon/nerdlab-512.png "$dir/nerdlab.png"
desktop @EXEC@ > "$dir/nerdlab.desktop"
install -m 644 LICENSE THIRD-PARTY-NOTICES "$dir/"
tar -czf "$out/$name.tar.gz" --owner=0 --group=0 -C "$work/tar" nerdlab

# ---- deb
root="$work/deb/debian/nerdlab"
mkdir -p "$root/DEBIAN" "$root/usr/bin" "$root/usr/share/applications" "$root/usr/share/doc/nerdlab" \
  "$root/usr/share/icons/hicolor/512x512/apps" "$root/usr/share/icons/hicolor/256x256/apps"
install -m 755 "$bin" "$root/usr/bin/nerdlab"
desktop nerdlab > "$root/usr/share/applications/nerdlab.desktop"
install -m 644 nerdlab/icon/nerdlab-512.png "$root/usr/share/icons/hicolor/512x512/apps/nerdlab.png"
install -m 644 nerdlab/icon/nerdlab.png "$root/usr/share/icons/hicolor/256x256/apps/nerdlab.png"
install -m 644 LICENSE "$root/usr/share/doc/nerdlab/copyright"
install -m 644 THIRD-PARTY-NOTICES "$root/usr/share/doc/nerdlab/"
# The libraries it links to, as this distro packages them; the rest it opens while running.
printf 'Source: nerdlab\n\nPackage: nerdlab\nArchitecture: any\n' > "$work/deb/debian/control"
linked=$(cd "$work/deb" && dpkg-shlibdeps -O debian/nerdlab/usr/bin/nerdlab | sed -n 's/^shlibs:Depends=//p')
[[ -n $linked ]] || { echo 'dpkg-shlibdeps found no libraries' >&2; exit 1; }
cat > "$root/DEBIAN/control" <<CONTROL
Package: nerdlab
Version: $version
Architecture: $deb_arch
Maintainer: NerdLab <https://github.com/cancunjc/nerdlab>
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Depends: $linked, libvulkan1, libwayland-client0, curl
Recommends: mesa-vulkan-drivers, git
Section: devel
Priority: optional
Homepage: https://cancunjc.github.io/nerdlab/
Description: Terminals and AI coding agents side by side
 NerdLab runs your terminals and coding agents in spaces, tabs and panes, with
 a file editor, Git panel and a pixel office where every agent gets a desk.
CONTROL
dpkg-deb --root-owner-group --build "$root" "$out/$name.deb"

cd "$out"
for f in "$name.deb" "$name.tar.gz"; do sha256sum "$f" > "$f.sha256"; done
cat "$name".*.sha256
