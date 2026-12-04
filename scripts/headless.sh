#!/usr/bin/env bash
# Runs a command inside its own headless sway, never on the user's session.
# Usage: scripts/headless.sh <command> [arguments…]
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
run="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/blattwerk-headless-$$"
mkdir -p "$run"; chmod 700 "$run"
# XDG_SESSION_TYPE as in a real Wayland session: Electron picks its display backend from it
clean_env=(env -u WAYLAND_DISPLAY -u DISPLAY -u SWAYSOCK -u HYPRLAND_INSTANCE_SIGNATURE XDG_RUNTIME_DIR="$run" XDG_SESSION_TYPE=wayland)
"${clean_env[@]}" WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 sway -c "$here/scripts/sway.conf" >"$run/sway.log" 2>&1 &
sway_pid=$!
trap 'kill $sway_pid 2>/dev/null || true; rm -rf "$run"' EXIT
sock=""
for _ in $(seq 50); do sock=$(ls "$run" | grep -m1 '^wayland-[0-9]*$' || true); [ -n "$sock" ] && break; sleep 0.1; done
[ -n "$sock" ] || { echo "sway did not start"; cat "$run/sway.log"; exit 1; }
"${clean_env[@]}" WAYLAND_DISPLAY="$sock" BLATTWERK_HEADLESS=1 "$@"
