#!/usr/bin/env bash
# Ανοίγει το μενού του tvbox σε Chrome kiosk και το ξανανοίγει αν κλείσει.
set -u

LAUNCHER_URL="${LAUNCHER_URL:-file://$HOME/tvbox/launcher/frontend/index.html}"
PROFILE="$HOME/.local/share/tvbox/chrome-launcher"
mkdir -p "$PROFILE"

while true; do
  # Αν ο Chrome «έσκασε», να μη βγάζει τη μπάρα «Επαναφορά σελίδων;».
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
    "$PROFILE/Default/Preferences" 2>/dev/null || true

  google-chrome \
    --user-data-dir="$PROFILE" \
    --kiosk "$LAUNCHER_URL" \
    --no-first-run --no-default-browser-check \
    --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --disable-features=Translate,MediaRouter \
    --password-store=basic \
    --check-for-update-interval=31536000 \
    --autoplay-policy=no-user-gesture-required \
    --lang=el

  sleep 2
done
