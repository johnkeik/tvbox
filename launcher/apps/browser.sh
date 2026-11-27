#!/usr/bin/env bash
# Κανονικός Chrome για ελεύθερη πλοήγηση (δικό του προφίλ, μεγιστοποιημένος).
profile="$HOME/.local/share/tvbox/chrome-browser"
mkdir -p "$profile"
sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' \
  "$profile/Default/Preferences" 2>/dev/null || true
exec google-chrome \
  --user-data-dir="$profile" \
  --class=tvbox-browser \
  --start-maximized \
  --no-first-run --no-default-browser-check \
  --disable-session-crashed-bubble \
  --password-store=basic \
  --enable-features=VaapiVideoDecoder,VaapiVideoDecodeLinuxGL \
  --lang=el \
  "${@:-https://www.google.com}"
