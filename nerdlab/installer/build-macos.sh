#!/bin/bash
# Packs the macOS build (run on macOS, after `cargo build --release --locked --target <triple>`):
#   build-macos.sh aarch64-apple-darwin -> dist/NerdLab-macos-arm64.dmg
#   build-macos.sh x86_64-apple-darwin  -> dist/NerdLab-macos-x86_64.dmg
# and its .sha256. The app is signed ad hoc only (no Apple Developer ID, not
# notarized): macOS asks before the first start. herdr-core isn't inside: the app
# offers to install it on the first start. Used by nerdlab-unix.yml.
set -euo pipefail
[[ $(uname -s) == Darwin ]] || { echo 'build-macos.sh runs on macOS.' >&2; exit 1; }
cd "$(dirname "$0")/../.."
triple=${1:?usage: build-macos.sh <rust target>}
case "$triple" in
  aarch64-apple-darwin) arch=arm64 ;;
  x86_64-apple-darwin) arch=x86_64 ;;
  *) echo "unsupported target $triple" >&2; exit 1 ;;
esac
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
name="NerdLab-macos-$arch"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p dist

app="$work/dmg/NerdLab.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "target/$triple/release/nerdlab" "$app/Contents/MacOS/NerdLab"
lipo "$app/Contents/MacOS/NerdLab" -verify_arch "$arch"
cp assets/icons/nerdlab.icns "$app/Contents/Resources/NerdLab.icns"
cp LICENSE THIRD-PARTY-NOTICES "$app/Contents/Resources/"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
    <key>CFBundleExecutable</key><string>NerdLab</string>
    <key>CFBundleIdentifier</key><string>io.github.cancunjc.nerdlab</string>
    <key>CFBundleName</key><string>NerdLab</string>
    <key>CFBundleDisplayName</key><string>NerdLab</string>
    <key>CFBundleIconFile</key><string>NerdLab</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>$version</string>
    <key>CFBundleVersion</key><string>$version</string>
    <key>NSMicrophoneUsageDescription</key><string>Terminal programs running in NerdLab can use the microphone, for example for voice input.</string>
    <key>NSCameraUsageDescription</key><string>Terminal programs running in NerdLab can use the camera.</string>
    <key>NSAppleEventsUsageDescription</key><string>Terminal programs running in NerdLab can use AppleScript to control other apps.</string>
    <key>NSPrincipalClass</key><string>NSApplication</string>
    <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
ln -s /Applications "$work/dmg/Applications"
rm -f "dist/$name.dmg"
hdiutil create -volname NerdLab -srcfolder "$work/dmg" -fs HFS+ -format UDZO "dist/$name.dmg"
cd dist
shasum -a 256 "$name.dmg" | tee "$name.dmg.sha256"
