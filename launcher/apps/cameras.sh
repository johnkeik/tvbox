#!/usr/bin/env bash
# Κάμερες: «grid» = και οι δύο δίπλα-δίπλα (SD), «1»/«2» = μία σε πλήρη οθόνη (HD).
#   cameras.sh [grid|1|2]
set -u
d="$(cd "$(dirname "$0")/../cameras" && pwd)"
. /etc/tvbox/cameras.env
mode=${1:-grid}
# Με μία μόνο κάμερα, το «grid» είναι απλώς αυτή σε πλήρη οθόνη.
[[ $mode == grid && ${CAM_COUNT:-2} -lt 2 ]] && mode=1
case $mode in
  grid)
    "$d/cam.sh" 1 sd left & p1=$!
    "$d/cam.sh" 2 sd right & p2=$!
    # Όταν κλείσει το ένα παράθυρο, κλείνει και το άλλο.
    wait -n; kill $p1 $p2 2>/dev/null; pkill -f 'tvbox-cam-(left|right)' 2>/dev/null
    ;;
  [0-9]*) exec "$d/cam.sh" "$mode" hd full ;;
esac
