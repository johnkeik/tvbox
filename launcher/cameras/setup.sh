#!/usr/bin/env bash
# Ζητά τα στοιχεία των καμερών Tapo και τα γράφει στο /etc/tvbox/cameras.env
# (ιδιοκτήτης ο χρήστης, chmod 600, εκτός repo). Τρέχει διαδραστικά:
#   ssh -t tv@tvbox ~/tvbox/launcher/cameras/setup.sh
set -euo pipefail
ENV=/etc/tvbox/cameras.env
echo "Στοιχεία καμερών Tapo (RTSP)."
echo "Χρειάζεται «Λογαριασμός κάμερας» από την εφαρμογή Tapo:"
echo "  κάμερα → ⚙ → Προηγμένες ρυθμίσεις → Λογαριασμός κάμερας"
echo "(ΟΧΙ ο λογαριασμός TP-Link/cloud)."
echo
read -rp "Πόσες κάμερες; [1]: " count; count=${count:-1}
names=(); hosts=()
for ((i=1; i<=count; i++)); do
  read -rp "Όνομα κάμερας $i [Κάμερα $i]: " n; names+=("${n:-Κάμερα $i}")
  read -rp "IP κάμερας $i: " h; hosts+=("$h")
done
read -rp "Username (ίδιο για όλες): " u
read -rsp "Κωδικός: " p; echo
sudo install -d -m 755 /etc/tvbox
tmp=$(mktemp); chmod 600 "$tmp"
{
  printf 'CAM_USER=%q\nCAM_PASS=%q\nCAM_COUNT=%q\n' "$u" "$p" "$count"
  for ((i=1; i<=count; i++)); do
    printf 'CAM%d_NAME=%q\nCAM%d_HOST=%q\n' "$i" "${names[i-1]}" "$i" "${hosts[i-1]}"
  done
} > "$tmp"
sudo install -m 600 -o "$(id -un)" -g "$(id -gn)" "$tmp" "$ENV"
rm -f "$tmp"
echo "Αποθηκεύτηκε στο $ENV (600)."
