#!/bin/sh
# Installs NerdLab for your user (no root): ~/.local/bin/nerdlab and a launcher entry.
#   ./install.sh              install or update
#   ./install.sh --uninstall  remove it (your data in ~/.config/nerdlab stays)
set -eu
cd "$(dirname "$0")"
bin="$HOME/.local/bin"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
icon="$data/icons/hicolor/512x512/apps/nerdlab.png"
entry="$data/applications/nerdlab.desktop"

if [ "${1:-}" = --uninstall ]; then
  rm -f "$bin/nerdlab" "$icon" "$entry"
  echo "NerdLab was removed. Your data is still in ${XDG_CONFIG_HOME:-$HOME/.config}/nerdlab."
  exit 0
fi

mkdir -p "$bin" "$(dirname "$icon")" "$(dirname "$entry")"
# Replaced whole, so updating doesn't disturb a NerdLab that is open.
cp nerdlab "$bin/nerdlab.new" && chmod 755 "$bin/nerdlab.new" && mv -f "$bin/nerdlab.new" "$bin/nerdlab"
cp nerdlab.png "$icon"
sed "s|@EXEC@|\"$bin/nerdlab\"|" nerdlab.desktop > "$entry"
update-desktop-database "$data/applications" 2>/dev/null || true
missing=$(ldd "$bin/nerdlab" 2>/dev/null | sed -n 's/^[[:space:]]*\(.*\) => not found.*/  \1/p')
[ -z "$missing" ] || printf 'NerdLab needs these libraries from your distro:\n%s\n' "$missing"
echo "Installed $bin/nerdlab. Open NerdLab from your app launcher."
case ":$PATH:" in *":$bin:"*) ;; *) echo "To type 'nerdlab' in a terminal, add $bin to your PATH." ;; esac
