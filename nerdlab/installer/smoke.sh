#!/bin/bash
# CI only: opens an installed NerdLab, makes a space, and checks it reports no errors.
#   smoke.sh <nerdlab binary> <folder for the picture and logs> [command that opens the window...]
set -euo pipefail
bin=$1 out=$2; shift 2
mkdir -p "$out"
"$bin" --version
curl -fsSL https://releases.herdr.dev/core/install.sh | sh
if (($#)); then "$@" > "$out/app.log" 2>&1 & else "$bin" > "$out/app.log" 2>&1 & fi
for _ in $(seq 120); do "$bin" ls > /dev/null 2>&1 && break; sleep 1; done
"$bin" ls > /dev/null || { echo 'the window did not open'; tail -50 "$out/app.log"; exit 1; }
"$bin" do space.new --name smoke --folder "$HOME" --argv '["sh","-c","echo hello from NerdLab; exec sleep 600"]'
sleep 12
"$bin" shot "$out/window.png"
"$bin" status | tee "$out/status.json"
"$bin" ls > "$out/ls.json"
grep -q smoke "$out/ls.json"
python3 -c 'import json,sys; e=json.load(open(sys.argv[1]))["errors"]; sys.exit("errors: %s" % e if e else 0)' "$out/status.json"
"$bin" do window.close
