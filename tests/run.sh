#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT

# Keep the test extension, settings and session bus separate from the desktop.
unset DISPLAY WAYLAND_DISPLAY SESSION_MANAGER XDG_SESSION_ID
export HOME="$tmp" XDG_RUNTIME_DIR="$tmp/run" XDG_CONFIG_HOME="$tmp/config"
export XDG_DATA_HOME="$tmp/data" XDG_CACHE_HOME="$tmp/cache" GSETTINGS_BACKEND=keyfile
testdir="$XDG_DATA_HOME/gnome-shell/extensions/check@local"
mkdir -m 700 -p "$XDG_RUNTIME_DIR" "$testdir"
cp extension.js "$testdir/subject.js"
cp tests/check.js "$testdir/extension.js"
echo '{"uuid":"check@local","name":"Check","description":"Headless test","shell-version":["51"]}' > "$testdir/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['check@local']"

cd "$tmp"
if ! timeout 20s dbus-run-session -- gnome-shell --headless --wayland --no-x11 \
    --virtual-monitor 1024x768 >shell.log 2>&1 || ! grep -q 'CHECK complete' shell.log; then
    cat shell.log >&2
    exit 1
fi
grep 'CHECK ' shell.log
