#!/usr/bin/env bash
# Ανοίγει ένα URL ως «εφαρμογή» Chrome: ξεχωριστό προφίλ, χωρίς μπάρες,
# μεγιστοποιημένο (όχι πραγματικό fullscreen, για να χωράει το PiP από πάνω).
#   chrome-app.sh <όνομα-προφίλ> <url> [επιπλέον flags Chrome...]
set -eu
name=$1 url=$2; shift 2
profile="$HOME/.local/share/tvbox/chrome-$name"
mkdir -p "$profile"
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
  "$profile/Default/Preferences" 2>/dev/null || true
exec google-chrome \
  --user-data-dir="$profile" \
  --class="tvbox-$name" \
  --app="$url" \
  --start-maximized \
  --no-first-run --no-default-browser-check \
  --noerrdialogs --disable-session-crashed-bubble \
  --password-store=basic \
  --autoplay-policy=no-user-gesture-required \
  --enable-features=VaapiVideoDecoder,VaapiVideoDecodeLinuxGL \
  --lang=el \
  "$@"
