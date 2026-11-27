#!/usr/bin/env bash
# Μία κάμερα Tapo σε mpv, χαμηλή καθυστέρηση, αυτόματη επανασύνδεση.
# Οι Tapo στέλνουν ήχο με ακανόνιστα timestamps: --untimed/--video-sync=desync
# ώστε η εικόνα να μη «συγχρονίζεται» με αυτόν (λιγότερο κόλλημα και καθυστέρηση).
#   cam.sh <1|2> <hd|sd> <full|left|right|pip> [επιπλέον flags mpv...]
set -u
n=$1 quality=$2 layout=$3; shift 3
# shellcheck disable=SC1091
. /etc/tvbox/cameras.env
host_var="CAM${n}_HOST"; host=${!host_var}
stream=stream1; [[ $quality == sd ]] && stream=stream2
user=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$CAM_USER")
pass=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$CAM_PASS")
# Το URL περιέχει τον κωδικό: το δίνουμε στο mpv μέσω αρχείου 600 (όχι στη
# γραμμή εντολών, που φαίνεται στο ps) και δεν το τυπώνουμε στο log.
plist="${XDG_RUNTIME_DIR:-/tmp}/tvbox-cam-$n-$quality.m3u"
( umask 077; printf 'rtsp://%s:%s@%s:554/%s\n' "$user" "$pass" "$host" "$stream" > "$plist" )
unset CAM_PASS pass

case $layout in
  full)  geo=(--geometry=100%x100%+0+0 --title="tvbox-cam-full-$n") ;;
  left)  geo=(--geometry=50%x100%+0%+0% --title="tvbox-cam-left-$n" --mute=yes) ;;
  right) geo=(--geometry=50%x100%+100%+0% --title="tvbox-cam-right-$n" --mute=yes) ;;
  pip)   geo=(--geometry=25%x25%-24+24 --title="tvbox-pip" --mute=yes --ontop) ;;
esac

while true; do
  mpv --playlist="$plist" \
    --msg-level=all=warn \
    --no-config --hwdec=vaapi --vo=gpu \
    --profile=low-latency --rtsp-transport=tcp \
    --untimed --video-sync=desync \
    --cache=no --demuxer-lavf-o-add=fflags=+nobuffer \
    --network-timeout=5 \
    --no-border --keepaspect-window=no --force-window=immediate \
    --no-osc --osd-level=0 --no-input-default-bindings \
    --input-conf="$(dirname "$0")/cam-input.conf" \
    "${geo[@]}" "$@"
  rc=$?
  # 0 = ο χρήστης το έκλεισε (q/Esc). Αλλιώς χάθηκε η ροή: ξαναδοκιμάζουμε.
  [[ $rc == 0 ]] && exit 0
  sleep 2
done
