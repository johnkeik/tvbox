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

phase_base_fan() {
  log "Ανεμιστήρας (mbpfan)"
  # Χωρίς έλεγχο ο ανεμιστήρας του Mac mini μένει στο ελάχιστο (CPU στους 90+°C).
  apt_install mbpfan
  if install_file "$REPO_DIR/config/mbpfan/mbpfan.conf" /etc/mbpfan.conf; then
    sudo systemctl restart mbpfan
  fi
  sudo systemctl enable --now mbpfan
}

phase_base_boot() {
  log "Αθόρυβη εκκίνηση (GRUB 0″, χωρίς μηνύματα)"
  if install_file "$REPO_DIR/config/grub/tvbox.cfg" /etc/default/grub.d/tvbox.cfg; then
    sudo update-grub
  fi
  # Αναμονή του EFI (το debian είναι ήδη πρώτο στη σειρά)
  if command -v efibootmgr >/dev/null && [ -d /sys/firmware/efi ]; then
    sudo efibootmgr -t 0 >/dev/null || warn "efibootmgr -t 0 απέτυχε"
  fi
  # χωρίς motd/«Last login» στο tty1 πριν ανοίξει το X
  touch "$HOME/.hushlogin"
}

phase_base() {
  phase_base_hostname
  phase_base_apt
  phase_base_locale
  phase_base_packages
  phase_base_wifi_driver
  phase_base_network
  phase_base_audio
  phase_base_fan
  phase_base_boot
}

# --------------------------------------------------------------------------
# Φάση 2: γραφικά (Xorg + Openbox + autologin + Chrome kiosk)
# --------------------------------------------------------------------------

# Αντιγράφει αρχείο μόνο αν διαφέρει. Επιστρέφει 0 αν άλλαξε.
install_file() { # <src> <dst> [mode] [owner]
  local src=$1 dst=$2 mode=${3:-644} owner=${4:-root}
  if ! sudo cmp -s "$src" "$dst" 2>/dev/null; then
    if [[ $owner == root ]]; then
      sudo install -D -m "$mode" -o root -g root "$src" "$dst"
    else
      # Αρχεία του χρήστη: χωρίς sudo, ώστε και οι φάκελοι (π.χ. ~/.config) να είναι δικοί του.
      install -D -m "$mode" "$src" "$dst"
    fi
    echo "  → $dst"
    return 0
  fi
  return 1
}

phase_graphics_chrome_repo() {
  log "Google Chrome (επίσημο apt repo)"
  local key=/etc/apt/keyrings/google-chrome.asc
  local list=/etc/apt/sources.list.d/google-chrome.list
  if [[ ! -s $key ]]; then
    sudo install -d -m 755 /etc/apt/keyrings
    curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | sudo tee "$key" >/dev/null
  fi
  local line="deb [arch=amd64 signed-by=$key] https://dl.google.com/linux/chrome/deb/ stable main"
  if [[ "$(cat "$list" 2>/dev/null)" != "$line" ]]; then
    echo "$line" | sudo tee "$list" >/dev/null
    sudo apt-get update -q
  fi
}

phase_graphics_packages() {
  log "Xorg, Openbox, γραμματοσειρές"
  apt_install \
    xserver-xorg-core xserver-xorg-input-libinput xinit x11-xserver-utils \
    openbox python3-xdg unclutter-xfixes dbus-x11 xdotool wmctrl scrot x11-utils \
    xdg-desktop-portal xdg-desktop-portal-gtk at-spi2-core \
    fonts-noto-core fonts-noto-color-emoji fonts-dejavu-core \
    google-chrome-stable
}

phase_graphics_keyboard() {
  log "Πληκτρολόγιο US + ελληνικά (Alt+Shift)"
  local f=/etc/default/keyboard
  if ! grep -q '^XKBLAYOUT="us,gr"' "$f"; then
    sudo sed -i 's/^XKBLAYOUT=.*/XKBLAYOUT="us,gr"/; s/^XKBOPTIONS=.*/XKBOPTIONS="grp:alt_shift_toggle"/' "$f"
    sudo udevadm trigger --subsystem-match=input --action=change || true
  fi
}

phase_graphics_session() {
  log "Autologin + X + Openbox"
  local home tmp
  home=$(getent passwd "$TV_USER" | cut -d: -f6)
  tmp=$(mktemp)

  sed "s/@TV_USER@/$TV_USER/" "$REPO_DIR/config/systemd/getty-autologin.conf" > "$tmp"
  if install_file "$tmp" /etc/systemd/system/getty@tty1.service.d/autologin.conf; then
    sudo systemctl daemon-reload
    REBOOT_NEEDED=1
  fi
  rm -f "$tmp"

  install_file "$REPO_DIR/config/xorg/10-tvbox.conf" /etc/X11/xorg.conf.d/10-tvbox.conf || true
  install_file "$REPO_DIR/config/chrome/tvbox-policies.json" /etc/opt/chrome/policies/managed/tvbox.json || true

  install_file "$REPO_DIR/config/openbox/rc.xml"    "$home/.config/openbox/rc.xml"    644 "$TV_USER" || true
  install_file "$REPO_DIR/config/openbox/autostart" "$home/.config/openbox/autostart" 644 "$TV_USER" || true
  install_file "$REPO_DIR/config/xdg-desktop-portal/portals.conf" "$home/.config/xdg-desktop-portal/portals.conf" 644 "$TV_USER" || true
  install_file "$REPO_DIR/config/wireplumber/51-tvbox-hdmi.conf" \
    "$home/.config/wireplumber/wireplumber.conf.d/51-tvbox-hdmi.conf" 644 "$TV_USER" || true

  printf 'exec openbox-session\n' > "$home/.xinitrc"

  # Στο tty1 το login ξεκινά κατευθείαν το X (χωρίς μηνύματα στην οθόνη).
  local marker='# tvbox: startx στο tty1'
  if ! grep -qF "$marker" "$home/.bash_profile" 2>/dev/null; then
    cat >> "$home/.bash_profile" <<EOF

$marker
[ -f ~/.profile ] && . ~/.profile
if [ -z "\$DISPLAY" ] && [ "\$(tty)" = /dev/tty1 ]; then
  exec startx -- -keeptty -nolisten tcp vt1 >"\$HOME/.local/share/tvbox/xorg-session.log" 2>&1
fi
EOF
  fi
  mkdir -p "$home/.local/share/tvbox"
  chmod +x "$REPO_DIR/launcher/kiosk.sh"
}

phase_graphics() {
  phase_graphics_chrome_repo
  phase_graphics_packages
  phase_graphics_keyboard
  phase_graphics_session
}

# --------------------------------------------------------------------------
# Φάση 3: εφαρμογές
# --------------------------------------------------------------------------

phase_apps_stremio() {
  log "Stremio (Flatpak) + mpv"
  local home
  home=$(getent passwd "$TV_USER" | cut -d: -f6)
  apt_install flatpak mpv
  sudo flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
  if ! flatpak info com.stremio.Stremio >/dev/null 2>&1; then
    sudo flatpak install -y --noninteractive flathub com.stremio.Stremio
  fi
  install_file "$REPO_DIR/config/mpv/mpv.conf" "$home/.config/mpv/mpv.conf" 644 "$TV_USER" || true
  install_file "$REPO_DIR/config/gtk/stremio-gtk.css" \
    "$home/.var/app/com.stremio.Stremio/config/gtk-4.0/gtk.css" 644 "$TV_USER" || true
}

# Spotify: επίσημος client (repository.spotify.com). Τρέχει κρυφός στο παρασκήνιο
# (apps.yaml: background) ως συσκευή Spotify Connect· το μενού τον ελέγχει με
# playerctl (MPRIS). Το spotifyd/librespot δεν παίζει: η Spotify αρνείται τα κλειδιά ήχου.
# Το κλειδί του repo αλλάζει (λήγει 2027-02): το νέο ID φαίνεται στην υπογραφή του
# https://repository.spotify.com/dists/stable/InRelease.
SPOTIFY_KEY_ID=5384CE82BA52C83A
phase_apps_spotify() {
  log "Spotify (επίσημο apt repo)"
  local key=/etc/apt/keyrings/spotify.gpg
  local list=/etc/apt/sources.list.d/spotify.list
  if ! gpg --show-keys "$key" 2>/dev/null | grep -q "$SPOTIFY_KEY_ID"; then
    sudo install -d -m 755 /etc/apt/keyrings
    curl -fsSL "https://download.spotify.com/debian/pubkey_$SPOTIFY_KEY_ID.gpg" \
      | sudo gpg --dearmor --yes -o "$key"
    sudo chmod 644 "$key"
  fi
  local line="deb [arch=amd64 signed-by=$key] https://repository.spotify.com stable non-free"
  if [[ "$(cat "$list" 2>/dev/null)" != "$line" ]]; then
    echo "$line" | sudo tee "$list" >/dev/null
    sudo apt-get update -q
  fi
  apt_install spotify-client playerctl
}

# Τζάκι για τις σκηνές Cozy/Fireplace: 5,5′ από ένα 10ωρο βίντεο του YouTube, σε
# loop χωρίς ένωση → ~/.local/share/tvbox/media/fireplace.mp4 (εκτός repo).
# yt-dlp: το πακέτο του Debian είναι παλιό για το YouTube → venv από PyPI· θέλει
# και JavaScript runtime (nodejs).
FIREPLACE_URL="https://www.youtube.com/watch?v=SnhGp-LyVCs"
FIREPLACE_SECTION="*600-930"
phase_apps_fireplace() {
  log "Τζάκι (βίντεο σε loop)"
  local home media venv
  home=$(getent passwd "$TV_USER" | cut -d: -f6)
  media="$home/.local/share/tvbox/media"
  venv="$home/.local/share/tvbox/ytdlp"
  [[ -f "$media/fireplace.mp4" ]] && return 0
  apt_install python3-venv nodejs ffmpeg
  mkdir -p "$media"
  [[ -x "$venv/bin/yt-dlp" ]] || python3 -m venv "$venv"
  "$venv/bin/pip" install -q -U "yt-dlp[default]"
  if [[ ! -f "$media/fireplace-src.mp4" ]]; then
    "$venv/bin/yt-dlp" --js-runtimes node -q --no-warnings -f "299+140/bv*[height<=1080][vcodec^=avc1]+ba[ext=m4a]" \
      --download-sections "$FIREPLACE_SECTION" --force-keyframes-at-cuts --merge-output-format mp4 \
      -o "$media/fireplace-src.mp4" "$FIREPLACE_URL"
  fi
  "$REPO_DIR/launcher/fireplace/make_loop.sh" "$media/fireplace-src.mp4" "$media/fireplace.mp4"
  rm -f "$media/fireplace-src.mp4"
}

phase_apps() {
  phase_apps_stremio
  phase_apps_spotify
  phase_apps_fireplace
}

# --------------------------------------------------------------------------
# Φάση 4: launcher (backend + μενού + πλήκτρα + PiP + σελίδα κινητού)
# --------------------------------------------------------------------------

phase_launcher() {
  log "Launcher: backend, καθολικά πλήκτρα"
  local home units
  home=$(getent passwd "$TV_USER" | cut -d: -f6)
  units="$home/.config/systemd/user"
  # ffmpeg: ζωντανή εικόνα κάμερας (MJPEG) στο widget της αρχικής.
  apt_install python3-yaml python3-evdev xdotool wmctrl pipewire-bin ffmpeg
  # Το tvbox-keys διαβάζει το /dev/input/* → ομάδα input (ισχύει μετά το reboot).
  if ! id -nG "$TV_USER" | grep -qw input; then
    sudo usermod -aG input "$TV_USER"
    REBOOT_NEEDED=1
  fi
  local changed=0
  for u in tvbox-backend tvbox-keys; do
    install_file "$REPO_DIR/config/systemd/$u.service" "$units/$u.service" 644 "$TV_USER" && changed=1
  done
  export XDG_RUNTIME_DIR="/run/user/$(id -u "$TV_USER")"
  if [[ $changed == 1 ]]; then systemctl --user daemon-reload; fi
  systemctl --user enable tvbox-backend tvbox-keys >/dev/null 2>&1
  systemctl --user restart tvbox-backend tvbox-keys
}

# --------------------------------------------------------------------------

main() {
  if [[ $EUID -eq 0 ]]; then
    echo "Τρέξε το ως χρήστης $TV_USER (με sudo), όχι ως root." >&2
    exit 1
  fi
  local phases=("$@")
  [[ ${#phases[@]} -eq 0 ]] && phases=(base graphics apps launcher)
  for p in "${phases[@]}"; do
    case $p in
      base) phase_base ;;
      graphics) phase_graphics ;;
      apps) phase_apps ;;
      launcher) phase_launcher ;;
      *) # και μεμονωμένα βήματα, π.χ. ./install.sh base_fan
         if declare -F "phase_$p" >/dev/null; then "phase_$p"
         else echo "Άγνωστη φάση: $p" >&2; exit 1; fi ;;
    esac
  done
  log "Τέλος."
  if [[ $REBOOT_NEEDED == 1 ]]; then
    warn "Χρειάζεται επανεκκίνηση: sudo reboot"
  fi
}

main "$@"
