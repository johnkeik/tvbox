#!/usr/bin/env bash
# tvbox installer — μετατρέπει ένα Mac mini 2012 με Debian 13 σε TV box.
# Idempotent: μπορεί να ξανατρέξει όσες φορές θέλουμε.
#
# Χρήση (στο Mac mini, ως χρήστης tv):
#   ./install.sh            # όλες οι φάσεις
#   ./install.sh base       # μόνο συγκεκριμένη φάση
#
# Μυστικά (WiFi, κάμερες) ΔΕΝ υπάρχουν στο repo. Ζουν μόνο στο Mac mini
# (NetworkManager keyfiles, /etc/tvbox/*.env με chmod 600).

set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TV_USER="${TV_USER:-tv}"
TV_HOSTNAME="${TV_HOSTNAME:-tvbox}"
export DEBIAN_FRONTEND=noninteractive

log()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
apt_install() { sudo -E apt-get install -y -q --no-install-recommends "$@"; }

REBOOT_NEEDED=0

# --------------------------------------------------------------------------
# Φάση 1: βάση
# --------------------------------------------------------------------------

phase_base_hostname() {
  log "Hostname → $TV_HOSTNAME"
  if [[ "$(hostnamectl --static)" != "$TV_HOSTNAME" ]]; then
    sudo hostnamectl set-hostname "$TV_HOSTNAME"
  fi
  if grep -q '^127\.0\.1\.1' /etc/hosts; then
    sudo sed -i "s/^127\.0\.1\.1.*/127.0.1.1\t$TV_HOSTNAME/" /etc/hosts
  else
    printf '127.0.1.1\t%s\n' "$TV_HOSTNAME" | sudo tee -a /etc/hosts >/dev/null
  fi
}

phase_base_apt() {
  log "apt: contrib + non-free"
  local f=/etc/apt/sources.list
  if [[ -f $f ]]; then
    # Προσθέτει contrib/non-free σε κάθε γραμμή debian που έχει main αλλά όχι contrib.
    sudo sed -i -E '/^deb(-src)? .*debian/ { / contrib/! s/ main( |$)/ main contrib non-free\1/ }' "$f"
  fi
  if [[ -f /etc/apt/sources.list.d/debian.sources ]]; then
    sudo sed -i -E '/^Components:/ { / contrib/! s/main/main contrib non-free/ }' \
      /etc/apt/sources.list.d/debian.sources
  fi
  sudo apt-get update -q
}

phase_base_locale() {
  log "Locales: en_US + el_GR"
  apt_install locales
  local changed=0
  for l in en_US.UTF-8 el_GR.UTF-8; do
    if ! grep -q "^$l UTF-8" /etc/locale.gen; then
      if grep -q "^# *$l UTF-8" /etc/locale.gen; then
        sudo sed -i "s/^# *$l UTF-8/$l UTF-8/" /etc/locale.gen
      else
        echo "$l UTF-8" | sudo tee -a /etc/locale.gen >/dev/null
      fi
      changed=1
    fi
  done
  if [[ $changed == 1 ]] || ! locale -a | grep -qi '^el_GR.utf8$'; then
    sudo locale-gen
  fi
}

phase_base_packages() {
  log "Πακέτα βάσης: headers, broadcom-sta, VA-API, PipeWire"
  apt_install \
    linux-headers-amd64 broadcom-sta-dkms \
    i965-va-driver vainfo \
    pipewire pipewire-pulse pipewire-alsa wireplumber alsa-utils \
    pciutils usbutils iw curl git rsync ca-certificates
  # Ο Ivy Bridge θέλει i965 (όχι iHD). Το libva αλλιώς δοκιμάζει πρώτα iHD.
  if ! grep -q '^LIBVA_DRIVER_NAME=' /etc/environment; then
    echo 'LIBVA_DRIVER_NAME=i965' | sudo tee -a /etc/environment >/dev/null
  fi
}

phase_base_wifi_driver() {
  log "Broadcom BCM4331 → wl (broadcom-sta)"
  # Το πακέτο βάζει blacklist για b43/ssb/bcma στο /etc/modprobe.d/broadcom-sta-dkms.conf.
  if ! lsmod | grep -q '^wl '; then
    sudo modprobe -r b43 bcma ssb 2>/dev/null || true
    sudo modprobe wl || { warn "Το wl δεν φόρτωσε — δες 'sudo dkms status'"; REBOOT_NEEDED=1; }
  fi
}

# Μεταφέρει το δίκτυο από ifupdown σε NetworkManager χωρίς να κόψει την
# τρέχουσα σύνδεση: οι αλλαγές στο ifupdown ισχύουν από το επόμενο reboot.
phase_base_network() {
  log "NetworkManager"
  local ifaces=/etc/network/interfaces
  apt_install network-manager

  # Αν το ifupdown έχει ακόμα WiFi με κωδικό, φτιάχνουμε από αυτό προφίλ NM
  # (ο κωδικός μένει μέσα στο Mac mini, σε keyfile 600 του NM).
  if [[ -f $ifaces ]] && sudo grep -q 'wpa-ssid' "$ifaces"; then
    local ssid psk
    ssid=$(sudo awk '/wpa-ssid/{print $2; exit}' "$ifaces")
    psk=$(sudo awk '/wpa-psk/{print $2; exit}' "$ifaces")
    if ! nmcli -t -f TYPE connection show | grep -q '802-11-wireless'; then
      sudo nmcli connection add type wifi con-name home-wifi ssid "$ssid" \
        wifi-sec.key-mgmt wpa-psk wifi-sec.psk "$psk" connection.autoconnect yes >/dev/null
      echo "Δημιουργήθηκε προφίλ NM 'home-wifi' για το $ssid"
    fi
    unset psk
  fi

  # Αφήνουμε στο ifupdown μόνο το loopback (με backup του παλιού αρχείου).
  if [[ -f $ifaces ]] && sudo grep -qE '^(auto|allow-hotplug|iface) +[^l]' "$ifaces"; then
    sudo install -m 600 "$ifaces" "/root/interfaces.pre-nm.$(date +%Y%m%d%H%M%S).bak"
    printf '# Το δίκτυο το διαχειρίζεται ο NetworkManager.\nsource /etc/network/interfaces.d/*\n\nauto lo\niface lo inet loopback\n' \
      | sudo tee "$ifaces" >/dev/null
    sudo chmod 644 "$ifaces"
    REBOOT_NEEDED=1
    warn "Το /etc/network/interfaces καθαρίστηκε — ο NM αναλαμβάνει μετά το reboot."
  fi

  if ! nmcli -t -f TYPE connection show | grep -q '802-11-wireless'; then
    warn "Δεν υπάρχει προφίλ WiFi. Σύνδεση με: nmtui  ή  nmcli device wifi connect <SSID> --ask"
  fi
}

phase_base_audio() {
  log "Ήχος (PipeWire)"
  # Το user session του tv τρέχει πάντα (και πριν το autologin), ώστε να
  # υπάρχει PipeWire για το backend.
  sudo loginctl enable-linger "$TV_USER"
}

phase_base() {
  phase_base_hostname
  phase_base_apt
  phase_base_locale
  phase_base_packages
  phase_base_wifi_driver
  phase_base_network
  phase_base_audio
}

# --------------------------------------------------------------------------

main() {
  if [[ $EUID -eq 0 ]]; then
    echo "Τρέξε το ως χρήστης $TV_USER (με sudo), όχι ως root." >&2
    exit 1
  fi
  local phases=("$@")
  [[ ${#phases[@]} -eq 0 ]] && phases=(base)
  for p in "${phases[@]}"; do
    case $p in
      base) phase_base ;;
      *) echo "Άγνωστη φάση: $p" >&2; exit 1 ;;
    esac
  done
  log "Τέλος."
  if [[ $REBOOT_NEEDED == 1 ]]; then
    warn "Χρειάζεται επανεκκίνηση: sudo reboot"
  fi
}

main "$@"
