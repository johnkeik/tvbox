#!/usr/bin/env bash
# YouTube για τηλεόραση (youtube.com/tv): χειρισμός με βελάκια/Enter/Esc.
# Το youtube.com/tv ανοίγει μόνο με user agent τηλεόρασης. Μένει ανοιχτό κρυφό
# (keep_alive) ώστε να δέχεται cast από το κινητό· γι' αυτό χωρίς throttling.
UA='Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36'
exec "$(dirname "$0")/chrome-app.sh" youtube "https://www.youtube.com/tv" --user-agent="$UA" \
  --disable-background-timer-throttling --disable-renderer-backgrounding \
  --disable-backgrounding-occluded-windows "$@"
