#!/usr/bin/env bash
# Screenshot of the built app in a headless sway, never on the user's session.
# Usage: npm run shot -- <file.md> <output.png> [theme-name, default github]
# Third-party themes such as github come from the folder in BLATTWERK_EXTRA_THEMES.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
file="$(realpath "${1:?file.md missing}")"
out="$(realpath -m "${2:?output.png missing}")"
theme="${3:-github}"
[ -f "$here/out/main/main.cjs" ] || (cd "$here" && node scripts/build.mjs)
run="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}/blattwerk-shot-$$"
mkdir -p "$run/shot" "$(dirname "$out")"; chmod 700 "$run"

clean_env=(env -u WAYLAND_DISPLAY -u DISPLAY -u SWAYSOCK -u HYPRLAND_INSTANCE_SIGNATURE XDG_RUNTIME_DIR="$run")
"${clean_env[@]}" WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 sway -c "$here/scripts/sway.conf" >"$run/sway.log" 2>&1 &
sway_pid=$!
trap 'kill $sway_pid 2>/dev/null || true; rm -rf "$run"' EXIT
sock=""
for _ in $(seq 50); do sock=$(ls "$run" | grep -m1 '^wayland-[0-9]*$' || true); [ -n "$sock" ] && break; sleep 0.1; done
[ -n "$sock" ] || { echo "sway did not start"; cat "$run/sway.log"; exit 1; }

electron="$(cd "$here" && node -e 'console.log(require("electron"))')"
"${clean_env[@]}" WAYLAND_DISPLAY="$sock" BLATTWERK_SHOT_DIR="$run/shot" \
  "$electron" --ozone-platform=wayland "$here/out/main/main.cjs" ${BLATTWERK_EXTRA_THEMES:+--theme-dir="$BLATTWERK_EXTRA_THEMES"} --theme="$theme" "$file" &
el_pid=$!
for _ in $(seq 150); do [ -f "$run/shot/ready" ] && break; sleep 0.2; done
[ -f "$run/shot/ready" ] || { echo "window did not become ready"; kill $el_pid 2>/dev/null; exit 1; }
sleep "${BLATTWERK_SHOT_DELAY:-0.5}"
"${clean_env[@]}" WAYLAND_DISPLAY="$sock" grim "$out"
touch "$run/shot/done"
wait $el_pid || true
echo "$out"
