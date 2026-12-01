#!/usr/bin/env bash
# Κλειδώνει κάθε συνδεδεμένη οθόνη σε 1920x1080 @ 60 Hz.
# Η HD 4000 βγάζει 4K/ultrawide μόνο στα 30 Hz μέσω HDMI (ασυνεχές βίντεο).
# Μια TV 4K κάνει μόνη της καλό upscaling από 1080p.
MODE="${TVBOX_MODE:-1920x1080}"
RATE="${TVBOX_RATE:-60}"

#
# Η συνδεδεμένη οθόνη γίνεται και «primary». Αλλιώς primary μένει μια
# αποσυνδεδεμένη έξοδος (DP1) και ο Chrome παίρνει λάθος ρυθμό ανανέωσης:
# τα animations και το 3D του μενού έπεφταν στα ~24 fps αντί για 60.
#
# Πρώτα σβήνει και ξανανάβει την έξοδο: μετά από κρύα εκκίνηση το X έβλεπε
# την HDMI συνδεδεμένη στα 1080p@60 αλλά η TV δεν έπαιρνε σήμα (2 φορές).
# Το --off αναγκάζει νέο link training.
first=1
xrandr | awk '/ connected/{print $1}' | while read -r out; do
  xrandr --output "$out" --off
  sleep 1
  if xrandr | sed -n "/^$out /,/^[^ ]/p" | grep -q "^ *$MODE "; then
    xrandr --output "$out" --mode "$MODE" --rate "$RATE" || xrandr --output "$out" --mode "$MODE"
  else
    xrandr --output "$out" --auto
  fi
  if [ "$first" = 1 ]; then xrandr --output "$out" --primary; first=0; fi
done
