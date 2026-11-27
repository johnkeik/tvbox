#!/usr/bin/env bash
# Stremio (Flatpak), χωρίς πλαίσιο παραθύρου. Το mpv διαβάζει το ~/.config/mpv/mpv.conf.
exec flatpak run com.stremio.Stremio --no-window-decorations "$@"
