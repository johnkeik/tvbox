#!/usr/bin/env bash
# Ανοίγει το μενού του tvbox (από το backend) σε Chrome και το ξανανοίγει αν κλείσει.
# Μεγιστοποιημένο χωρίς πλαίσιο, όχι πραγματικό fullscreen, ώστε οι εφαρμογές
# και το PiP να μπαίνουν κανονικά από πάνω του.
set -u

LAUNCHER_URL="${LAUNCHER_URL:-http://127.0.0.1:8080/}"
PROFILE="$HOME/.local/share/tvbox/chrome-launcher"
mkdir -p "$PROFILE"

while true; do
  # Περίμενε το backend (μέχρι ~30 s), αλλιώς άνοιξε έτσι κι αλλιώς.
  for _ in $(seq 60); do curl -fs -o /dev/null "$LAUNCHER_URL" && break; sleep 0.5; done

  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
    "$PROFILE/Default/Preferences" 2>/dev/null || true

  google-chrome \
    --user-data-dir="$PROFILE" \
    --class=tvbox-launcher \
    --app="$LAUNCHER_URL" \
    --start-maximized \
    --no-first-run --no-default-browser-check \
    --noerrdialogs --disable-infobars --disable-session-crashed-bubble \
    --disable-features=Translate,MediaRouter \
    --password-store=basic \
    --check-for-update-interval=31536000 \
    --lang=el

  sleep 2
done
