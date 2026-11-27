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

# Θέση/μέγεθος υπολογίζονται από την ανάλυση της οθόνης, ώστε το παράθυρο να
# ανοίγει κατευθείαν σωστά (το Openbox δεν μεγιστοποιεί τίποτα μόνο του).
read -r sw sh < <(xdotool getdisplaygeometry)
case $layout in
  full)  title="tvbox-cam-full-$n";  w=$sw;          h=$sh;          x=0;               y=0 ;;
  left)  title="tvbox-cam-left-$n";  w=$((sw / 2));  h=$sh;          x=0;               y=0 ;;
  right) title="tvbox-cam-right-$n"; w=$((sw / 2));  h=$sh;          x=$((sw / 2));     y=0 ;;
  pip)   title="tvbox-pip";          w=$((sw / 4));  h=$((sh / 4));  x=$((sw - w - 32)); y=32 ;;
esac
geo=(--title="$title" --geometry="${w}x${h}+${x}+${y}" --autofit-larger=100%x100%)
[[ $layout != full ]] && geo+=(--mute=yes)
[[ $layout == pip ]] && geo+=(--ontop)

# PiP: μόλις εμφανιστεί, «πάντα από πάνω» και η εστίαση πίσω στην εφαρμογή.
pip_focus() {
  [[ $layout == pip ]] || return
  local prev wid
  prev=$(xdotool getactivewindow 2>/dev/null)
  for _ in $(seq 150); do
    wid=$(wmctrl -l | awk -v t="$title" '$4 == t {print $1; exit}')
    [[ -n $wid ]] && break
    sleep 0.1
  done
  [[ -z $wid ]] && return
  wmctrl -i -r "$wid" -b add,above
  [[ -n $prev ]] && xdotool windowactivate "$prev" 2>/dev/null
}

while true; do
  pip_focus &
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
