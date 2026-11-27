# tvbox

Μετατρέπει ένα Mac mini 2012 (Debian 13, Intel HD 4000) σε TV box: ανοίγει
κατευθείαν σε μενού πλήρους οθόνης με πλακίδια (Stremio, YouTube, Browser,
Κάμερες, Cosmote TV, Ρυθμίσεις) και χειρίζεται με βελάκια/Enter/Back.

> Σε εξέλιξη. Ολοκληρωμένες φάσεις: **1 (βάση)**, **2 (γραφικά)**, **3 (εφαρμογές)**, **4 (launcher)**.

## Εγκατάσταση

Σε καθαρό Debian 13 (minimal, με SSH server), ως χρήστης `tv` με sudo:

```sh
git clone <repo-url> ~/tvbox
cd ~/tvbox
./install.sh
sudo reboot   # αν το ζητήσει
```

Το `install.sh` μπορεί να ξανατρέξει όσες φορές θέλουμε. Για μία μόνο φάση:
`./install.sh base`.

### Μυστικά

Κανένας κωδικός δεν μπαίνει στο repo.

- **Κάμερες**: `/etc/tvbox/cameras.env` (600). Ορίζονται/αλλάζουν με
  `ssh -t tv@tvbox ~/tvbox/launcher/cameras/setup.sh`. Θέλει «Λογαριασμό
  κάμερας» από την εφαρμογή Tapo (κάμερα → ⚙ → Προηγμένες ρυθμίσεις), όχι
  τον λογαριασμό TP-Link.
- **WiFi**: ο NetworkManager τον κρατά στο
  `/etc/NetworkManager/system-connections/` (root, 600). Στο πρώτο τρέξιμο
  μεταφέρεται αυτόματα από το `/etc/network/interfaces` του installer του
  Debian. Αλλιώς: `nmtui`.

## Τι κάνει κάθε φάση

1. **Βάση**: hostname `tvbox`, apt `contrib non-free`, locales `el_GR`,
   driver `wl` (broadcom-sta) για το ενσωματωμένο WiFi BCM4331, δίκτυο σε
   NetworkManager, VA-API (i965, HW decode H.264/MPEG-2), PipeWire.
2. **Γραφικά**: autologin του `tv` στο tty1 → `startx` → Openbox (χωρίς
   πλαίσια/μενού, κάθε παράθυρο μεγιστοποιημένο) → Chrome kiosk με το μενού
   (`launcher/kiosk.sh`, ξαναξεκινά αν κλείσει). Google Chrome από το repo
   της Google, policies στο `/etc/opt/chrome/policies/managed/tvbox.json`.
   Πληκτρολόγιο US + ελληνικά με **Alt+Shift**. Χωρίς DPMS/screensaver,
   κρυφός κέρσορας (unclutter).

3. **Εφαρμογές** (`launcher/apps/`):
   - `stremio.sh`: Stremio (Flatpak). Το mpv του διαβάζει το
     `~/.config/mpv/mpv.conf` (VA-API για H.264, ελαφριά απεικόνιση).
   - `youtube.sh`: youtube.com/tv σε Chrome `--app` με user agent TV.
   - `browser.sh`: κανονικός Chrome.
   - `cameras.sh [grid|1|2]`: κάμερες Tapo με mpv (RTSP/tcp, χαμηλή
     καθυστέρηση, αυτόματη επανασύνδεση). Με μία κάμερα ανοίγει σε πλήρη
     οθόνη. Esc κλείνει.
   - Οδηγός Xorg `intel` (SNA) με **TearFree** και έξοδος πάντα
     **1080p @ 60 Hz** (`launcher/display.sh`): η HD 4000 βγάζει 4K μόνο
     στα 30 Hz μέσω HDMI.

4. **Launcher**: μενού με πλακίδια (`launcher/frontend/`), backend σε
   Python (`tvbox-backend`, θύρα 8080) και καθολικά πλήκτρα (`tvbox-keys`,
   python-evdev). Το YouTube μένει ανοιχτό κρυφά, ώστε να δέχεται cast από το
   κινητό. Σελίδα τηλεκοντρόλ: **http://192.168.2.9:8080/remote**.
   Η αρχική δείχνει ρολόι, καιρό Θεσσαλονίκης (Open-Meteo) και ζωντανή εικόνα
   της κάμερας (Enter → πλήρης οθόνη). Ο ουρανός στο φόντο ακολουθεί την ώρα
   (ανατολή, δύση, νύχτα) και τη συννεφιά. Η εικόνα της κάμερας σερβίρεται μόνο
   στο ίδιο το Mac mini, όχι στο δίκτυο.

## Πώς προσθέτω εφαρμογή

Μια εγγραφή στο `apps.yaml` (οδηγίες στην αρχή του αρχείου), π.χ. μια σελίδα
ως εφαρμογή:

```yaml
  - id: netflix
    name: Netflix
    icon: tv.svg          # αρχείο στο launcher/frontend/icons/
    color: "#8a0b10"
    type: url
    url: https://www.netflix.com/
```

Μετά: `systemctl --user restart tvbox-backend` και F12 (ή reload του μενού).

## Πλήκτρα

| Πλήκτρο                | Ενέργεια                                         |
|------------------------|--------------------------------------------------|
| Βελάκια / Enter        | Κίνηση / επιλογή στο μενού                       |
| Esc (ή Back)           | Πίσω (στο μενού και στις εφαρμογές)              |
| **F12** / Home         | Κλείνει την εφαρμογή και γυρνά στο μενού         |
| **F10**                | Ανοίγει/κλείνει το PiP της κάμερας (πάνω δεξιά)  |
| **F9**                 | Επόμενη κάμερα στο PiP                           |
| Ένταση/Σίγαση (air mouse) | Ένταση συστήματος                             |
| Alt+Shift              | Εναλλαγή US / ελληνικά                           |
| Alt+Tab                | Εναλλαγή παραθύρων (διάγνωση)                    |

Οι αντιστοιχίσεις είναι στο `config/keys.yaml` (ονόματα από `sudo evtest`).

## Αντιμετώπιση προβλημάτων

### Χάθηκε το δίκτυο / δεν μπαίνω με SSH

Στο πληκτρολόγιο του Mac mini (login ως `tv`):

```sh
nmcli device                         # κατάσταση καρτών
nmcli connection up home-wifi        # επανασύνδεση
sudo nmtui                           # γραφικό μενού δικτύου
```

Το αρχικό `/etc/network/interfaces` υπάρχει ως backup στο
`/root/interfaces.pre-nm.*.bak`.

### Το ενσωματωμένο WiFi δεν εμφανίζεται

```sh
sudo dkms status          # πρέπει: broadcom-sta ... installed
lsmod | grep -E '^(wl|b43) '   # πρέπει να είναι φορτωμένο το wl, όχι το b43
```

Μετά από αναβάθμιση kernel το DKMS ξαναχτίζει το `wl` αυτόματα· χρειάζεται
το `linux-headers-amd64`. Η προειδοποίηση «Unpatched return thunk» στο
`dmesg` είναι ακίνδυνη σε αυτόν τον επεξεργαστή.

### Μαύρη οθόνη / δεν ανοίγει το μενού

Από SSH:

```sh
tail -50 ~/.local/share/tvbox/xorg-session.log   # μηνύματα X/Openbox/Chrome
DISPLAY=:0 scrot -o /tmp/shot.png                # στιγμιότυπο της οθόνης
sudo systemctl restart getty@tty1                # ξαναξεκινά όλη τη συνεδρία
```

Για κονσόλα στο Mac mini: **Ctrl+Alt+F2** (login ως `tv`), επιστροφή με
**Ctrl+Alt+F1**.

### Stremio: μαύρο παράθυρο ή αργεί ~50 s να ανοίξει

Λείπουν τα xdg-desktop-portal ή το `DISPLAY` στο systemd user environment
(το κάνει το Openbox autostart). Έλεγχος:
`systemctl --user is-active xdg-desktop-portal xdg-desktop-portal-gtk`.

### Ο ήχος δεν συμφωνεί με την εικόνα (Stremio)

`audio-delay` στο `config/mpv/mpv.conf` (θετικό = καθυστερεί ο ήχος).
Στην LG TV: εικονίδιο εισόδου «PC» ή Game Optimizer για λιγότερη καθυστέρηση.

### Το Home (F12) δεν κάνει τίποτα

```sh
systemctl --user status tvbox-keys tvbox-backend
journalctl --user -u tvbox-keys -n 20    # πρέπει: «παρακολουθώ: ... Keyboard»
id                                       # ο tv πρέπει να είναι στην ομάδα input
```

### VA-API

`vainfo` → πρέπει να δείχνει `Intel i965 driver ... Ivybridge` και
`VAProfileH264High : VAEntrypointVLD`.
