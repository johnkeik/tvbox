# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Τι είναι

Μετατροπή ενός **Mac mini 2012** (Debian 13 minimal, i5 Ivy Bridge, Intel HD 4000,
8 GB) σε TV box: autologin → X11 + Openbox → μενού πλήρους οθόνης (web UI σε
Chrome) με πλακίδια εφαρμογών, χειρισμός με βελάκια/Enter/Back, καθολικό Home,
PiP κάμερας και σελίδα τηλεκοντρόλ για κινητό. Η TV-στόχος είναι **LG UN7000 (4K)**·
κατά την ανάπτυξη είναι συνδεδεμένη μια ultrawide 3440×1440.

**Μίλα στον χρήστη στα ελληνικά.** Το UI και το README είναι στα ελληνικά.

## Ροή εργασίας

- Ο κώδικας γράφεται **εδώ** (Mac του χρήστη) και τρέχει στο Mac mini:
  `ssh tv@192.168.2.9` (κλειδί, `sudo` χωρίς κωδικό). Χρησιμοποίησέ το ελεύθερα
  για διάγνωση/δοκιμές.
- Γρήγορη δοκιμή: `rsync -a --exclude .git ./ tv@192.168.2.9:tvbox/` και μετά
  `ssh tv@192.168.2.9 'cd ~/tvbox && ./install.sh <φάση>'`.
- Τελική πηγή = το repo (δημόσιο: github.com/johnkeik/tvbox, push με SSH). Στο
  Mac mini: `cd ~/tvbox && git fetch && git reset --hard origin/main`.
- Δούλευε σε φάσεις· πριν από κάθε φάση πες στον χρήστη σε 3-4 γραμμές τι θα
  κάνεις, για ό,τι φαίνεται στην TV πες του **ακριβώς τι να κοιτάξει**, και κάνε
  commit στο τέλος κάθε φάσης. Ο χρήστης είναι μπροστά στην οθόνη και δοκιμάζει.
- **Αλλαγές δικτύου** (NetworkManager, WiFi): η σύνδεσή μας περνάει από WiFi.
  Πες πρώτα το σχέδιο· η νέα σύνδεση επαληθεύεται πριν πειραχτεί η παλιά.

### Μενού (HUD)

- `launcher/frontend/`: `index.html`, `hud.css`, `main.js` (δεδομένα, πλοήγηση,
  ρυθμίσεις), `scene3d.js` (three.js, `vendor/three.module.min.js` r170, MIT),
  `vendor/qrcode.js` (qrcode-generator, MIT), `remote.html` (κινητό). Γραμματοσειρές
  Commissioner, Advent Pro, Jura (OFL) στο `fonts/`. Το παλιό UI σβήστηκε.
- Τοπικά: `python3 tools/mock_backend.py` → http://127.0.0.1:8090/ (ψεύτικη
  κάμερα `tools/mock/cam.jpg`, ψεύτικα δίκτυα WiFi· κωδικός «wrong» = αποτυχία).
  Παράμετροι URL: `?focus=<id>`, `?theme=espresso|amber|titanium`,
  `?settings=1|wifi|pw|power`, `?stats=1`, `?q=`, `?fps=`, `?aa=0`, `?gl=0`,
  `?nohud=1`, `?t=`, `?nofocus=1`, `?scene=cozy|fireplace`. Στιγμιότυπα: headless Chrome με
  `--use-angle=swiftshader --enable-unsafe-swiftshader --virtual-time-budget=25000`.
- Μετά από αλλαγή στην TV, ξαναφόρτωσε το μενού:
  `kill $(pgrep -o -f "[c]lass=tvbox-launcher")` (το kiosk.sh το ξανανοίγει).
- Ρυθμίσεις (εφαρμογή «Ρυθμίσεις», `internal`): θέμα, ένταση, WiFi (υποσελίδα
  δικτύων· κωδικός σε πεδίο μέσα στη γραμμή, από πληκτρολόγιο ή το κείμενο του
  κινητού), κινητό (QR + URL, μη εστιάσιμη), ισχύς (διάλογος, προεπιλογή «Άκυρο»).
- Πλοήγηση: ↑/↓ σταθερή σειρά σε κύκλο (`ORDER` στο `main.js`): Καιρός →
  Κλιματιστικό → Εορτολόγιο → κάθε εφαρμογή χωριστά → Σύστημα → Σκηνές → Spotify
  (εξώφυλλο = άνοιγμα Spotify, μετά πλήκτρα) → Κάμερα. ←/→ μέσα στο widget, Enter
  ενέργεια. Η αρχική εστιάζει πάντα στο Stremio.
- Μετρήσεις στην HD 4000 (1080p, πλήρες 3D, AA): 60 fps, Chrome ~70% ενός πυρήνα,
  GPU Render ~75%. Χωρίς πλήκτρο για 20″ πέφτει στα 30 fps (GPU ~39%, Chrome ~60%).
  Η σκηνή σταματά όσο το μενού δεν έχει εστίαση.
- `./install.sh <φάση>_<βήμα>` τρέχει ένα μόνο βήμα (π.χ. `base_fan`).
- **Σκηνές Cozy / Fireplace** (πάνελ Σκηνές, Enter): τα πάνελ φεύγουν στα πλάγια,
  η 3D σκηνή σταματά, πίσω από το HUD παίζει `<video loop>` από `/media/fireplace.mp4`
  (backend, με Range· αρχεία στο `~/.local/share/tvbox/media`, εκτός repo). Cozy:
  η κάρτα Spotify κατεβαίνει κάτω δεξιά (←/→, Enter), βίντεο βουβό. Fireplace: μόνο
  τζάκι με ήχο, παύση Spotify. Έξοδος: Esc/Back, Home (μετρητής `home` στο `/api/ui`),
  ή blur. Το βίντεο: `./install.sh apps_fireplace` (yt-dlp σε venv από PyPI + nodejs,
  γιατί του Debian είναι παλιό· 5,5′ από το YouTube → `launcher/fireplace/make_loop.sh`,
  crossfade 3″ τέλους→αρχής, 1080p30 H.264). Οι 2 άλλες σκηνές μένουν οπτικές.
  Μουσική ανά σκηνή: `config/scenes.yaml` → `POST /api/scene` (playlist μόνο αν δεν
  παίζει ήδη κάτι· το OpenUri φέρνει μπροστά το Spotify → το backend το ξανακρύβει).
  Η σκηνή κλείνει σε blur μόνο αν κρατήσει >3″ (το Spotify κλέβει στιγμιαία την εστίαση).
- **Εργασίες (task manager)**: Enter στο πάνελ Σύστημα (η σίγαση έφυγε από εκεί).
  `/api/tasks`: δέντρο διεργασιών κάθε εφαρμογής (CPU % όλου του μηχανήματος, PSS),
  PIDs στο `$XDG_RUNTIME_DIR/tvbox-pids.json` (επιζούν από restart του backend,
  `KillMode=process`). Κλείσιμο από εκεί → `suppressed`: χωρίς autostart (κάθε 30″)
  μέχρι να ανοίξει ξανά από πλακίδιο. `?tasks=1|2` για δοκιμές.

### Χρήσιμες εντολές στο Mac mini

```sh
DISPLAY=:0 scrot -o /tmp/shot.png        # στιγμιότυπο (scp και Read για να το δεις)
DISPLAY=:0 wmctrl -lxG                   # παράθυρα (κλάση, τίτλος, γεωμετρία)
journalctl --user -u tvbox-backend -f    # backend
journalctl --user -u tvbox-keys -f       # καθολικά πλήκτρα
systemctl --user restart tvbox-backend tvbox-keys
sudo systemctl restart getty@tty1        # ξαναξεκινά όλη τη γραφική συνεδρία
curl -XPOST localhost:8080/api/launch -d '{"id":"stremio"}'   # API χωρίς UI
sudo intel_gpu_top                       # "Video" busy > 0 = HW decode
```

Για εντολές X από SSH: `export DISPLAY=:0 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus XDG_RUNTIME_DIR=/run/user/1000`
και `unset LC_ALL LC_CTYPE` (το Terminal του Mac στέλνει `LC_CTYPE=UTF-8`, που
δεν υπάρχει στο Linux → προειδοποιήσεις locale, και το GTK παραπονιέται).
Μην κάνεις `pkill -f` με μοτίβο που ταιριάζει και την ίδια την εντολή ssh.

### Ιδιωτικότητα

- **Κανένα μυστικό στο repo.** WiFi: keyfiles του NetworkManager. Κάμερες:
  `/etc/tvbox/cameras.env` (600), γράφεται από `launcher/cameras/setup.sh`
  (διαδραστικά, ο χρήστης το τρέχει με `ssh -t`). Μην τυπώνεις κωδικούς.
- Το RTSP URL (με κωδικό) δίνεται στο mpv μέσω playlist αρχείου 600 στο
  `$XDG_RUNTIME_DIR`, όχι στη γραμμή εντολών (`ps`) ούτε στο log.
- Η κάμερα είναι **babycam**. **Μην τραβάς στιγμιότυπα όσο είναι ανοιχτή
  κάμερα ή PiP** — κλείσε πρώτα (`/api/pip/toggle`, Esc) και έλεγξε με
  `wmctrl -l` ότι δεν υπάρχει παράθυρο `tvbox-cam-*`/`tvbox-pip`.
- **Η αρχική (μενού) δείχνει κι αυτή ζωντανά την κάμερα** (widget). Μην
  τραβάς στιγμιότυπο της TV όσο φαίνεται το μενού. Για το UI δοκίμαζε τοπικά
  με mock backend και ψεύτικη εικόνα (π.χ. headless Chrome· `?t=<ISO ώρα>`
  και `?cloud=<%>` αλλάζουν τον ουρανό, `?nofocus=1` ξεκινά την κάμερα χωρίς
  εστίαση παραθύρου). Τη ροή στην TV έλεγξέ την μετρώντας καρέ, όχι κοιτώντας τα.
- Το `/api/cam/<n>.mjpg` απαντά **μόνο σε 127.0.0.1** (403 από LAN). Ο κωδικός
  πάει στο ffmpeg μέσω αρχείου ffconcat 600 στο `$XDG_RUNTIME_DIR`.

## Αρχιτεκτονική

```
getty@tty1 (autologin tv) → ~/.bash_profile → startx → openbox-session
  └ ~/.config/openbox/autostart
      ├ dbus-update-activation-environment (DISPLAY → systemd user, για portals)
      ├ launcher/display.sh      → κλείδωμα 1920x1080@60
      ├ unclutter                → κρυφός κέρσορας
      └ launcher/kiosk.sh        → Chrome --app=http://127.0.0.1:8080/ (μενού), σε loop
systemd --user (linger):
  ├ tvbox-backend  launcher/backend/tvbox_backend.py  :8080 (0.0.0.0, χωρίς PIN — επιλογή χρήστη)
  └ tvbox-keys     launcher/backend/tvbox_keys.py     evdev → POST στο backend
```

- **`install.sh`**: idempotent, φάσεις `base graphics apps launcher` (χωρίς
  όρισμα = όλες). Πρέπει να μπορεί να στήσει τα πάντα σε καθαρό Debian 13.
  `install_file` αντιγράφει μόνο αν διαφέρει· αρχεία του χρήστη μπαίνουν
  **χωρίς sudo** (αλλιώς οι φάκελοι γίνονται root — έτσι «έσκαγε» ο Chrome).
- **`apps.yaml`**: ένα πλακίδιο = μία εγγραφή (`type: command|url|internal`,
  `window` = regex πάνω στο `wmctrl -lx`, `close`, `maximize`, `keep_alive`,
  `background`). Το backend το διαβάζει στην εκκίνηση (ή `POST /api/reload`).
- **Backend** (stdlib + python3-yaml): σερβίρει `launcher/frontend/`
  (`/` μενού, `/remote` κινητό) και το `/api/*` (apps, launch, home, back,
  key, type, volume, wifi, wifi/connect, pip/toggle, pip/next, power, state,
  weather, status, cam/<n>.mjpg, settings, ui).
  Το `POST /api/settings` (κουμπί του κινητού) κάνει Home και αυξάνει μετρητή στο
  `/api/ui`· το μενού τον διαβάζει κάθε 0,7 s όσο έχει εστίαση και ανοίγει τις Ρυθμίσεις.
  Μία «τρέχουσα» εφαρμογή: νέα εφαρμογή ή Home κλείνει την προηγούμενη
  (`keep_alive` → Esc + ελαχιστοποίηση). Μεγιστοποιεί το παράθυρο μόλις
  εμφανιστεί. Βρόχος 2 s: autostart των `background`, ανίχνευση cast, PiP από πάνω.
- **Cast YouTube**: το YouTube (`youtube.com/tv`, Chrome --app με UA Tizen)
  ξεκινά κρυφό στην εκκίνηση· όταν ένα κρυφό YouTube αρχίσει ήχο (pw-dump:
  stream με PID μέσα στο δέντρο διεργασιών του) → έρχεται μπροστά.
- **Πλήκτρα**: `config/keys.yaml` (home = KEY_HOMEPAGE/KEY_HOME/F12, back =
  KEY_BACK, pip_toggle = F10, pip_next = F9, ένταση). Ο χρήστης `tv` πρέπει να
  είναι στην ομάδα `input`. Δεν γίνεται grab· Esc πάει απευθείας στις εφαρμογές.
- **Παράθυρα**: Openbox χωρίς πλαίσια, **χωρίς** καθολικό κανόνα μεγιστοποίησης
  (θα έκανε το PiP να «τρεμοπαίζει» σε πλήρη οθόνη). Μεγιστοποιούν το backend
  και το `--start-maximized` του Chrome. Κάθε Chrome έχει `--class=tvbox-<id>`
  και δικό του προφίλ στο `~/.local/share/tvbox/chrome-<id>`. Το μενού **δεν**
  είναι `--kiosk` (πραγματικό fullscreen θα έμενε πάνω από τις εφαρμογές).
- **Αρχική (HUD)**: πυρήνας 3D στο κέντρο με το ρολόι, πάνελ αριστερά (καιρός,
  κλιματιστικό, εορτολόγιο/ήλιος) και δεξιά (κάμερα, Spotify, σκηνές, CPU/temp/
  WiFi/ένταση από `/api/status`), εφαρμογές σε τόξο από κάτω. Θέματα στο `hud.css`
  (`[data-theme]`), η επιλογή στο localStorage. Κλιματιστικό, Spotify και Σκηνές
  είναι **μόνο οπτικά** (ο χρήστης θα πει πότε θα τα συνδέσουμε). Καιρός:
  `/api/weather` → Open-Meteo, cache 10′, πόλη στο `WEATHER_PLACE`.
  Εορτολόγιο: `frontend/data/namedays.json` (alexstyl/Greek-namedays, public
  domain, + συμπληρώσεις Μαρία κ.λπ.)· οι κινητές με τον τύπο του Ορθόδοξου Πάσχα.
- **Widget κάμερας**: ffmpeg RTSP stream2 → MJPEG (`CamStream`), ένα κάθε φορά.
  Το frontend το διαβάζει με `fetch` και ζωγραφίζει σε canvas (ανιχνεύει
  κόλλημα, επανασύνδεση). Τρέχει μόνο όσο το μενού έχει εστίαση και είναι στην
  αρχική· το backend κόβει τη ροή σε κάθε `launch`. Οι Tapo έχουν ακανόνιστα
  timestamps → `setpts=N/(15*TB)`. Το ffmpeg κολλάει σε γεμάτο pipe και αγνοεί
  SIGTERM → κλείσε πρώτα το stdout, μετά SIGKILL αν χρειαστεί.
- **Spotify**: επίσημος client (`spotify-client` από repository.spotify.com,
  `./install.sh apps_spotify`, κλειδί repo στο `SPOTIFY_KEY_ID`, λήγει 2027-02).
  Ξεκινά κρυφός (`background`, `keep_alive`) και φαίνεται ως συσκευή Connect με το
  hostname· έχει και πλακίδιο. Πάνελ μέσω MPRIS: `/api/spotify` (GET κατάσταση,
  POST `action` play-pause/next/previous) → `playerctl -p spotify`. Κάθε `launch`
  άλλης εφαρμογής κάνει παύση. Το **spotifyd/librespot δεν παίζει** (η Spotify
  αρνείται τα κλειδιά ήχου: «error audio key 0 1», librespot #1649).
- **Κάμερες**: `launcher/cameras/cam.sh <n> <hd|sd> <full|left|right|pip>`
  (mpv, VA-API, low-latency, `--untimed`, loop επανασύνδεσης· exit 0 = ο χρήστης
  το έκλεισε). Γεωμετρία από `xdotool getdisplaygeometry`, ώστε να ανοίγει
  κατευθείαν σωστά. N κάμερες από `CAM_COUNT`· με μία, το «grid» = πλήρης οθόνη.

## Παγίδες που βρήκαμε (μην τις ξαναλύσεις)

- **Σχόλια XML στο `rc.xml` δεν επιτρέπεται να περιέχουν `--`** (π.χ. ονόματα
  flags). Το Openbox βγάζει διάλογο σφάλματος στην TV. Πάντα `xmllint --noout`.
- **Primary = η συνδεδεμένη έξοδος** (`display.sh`). Αλλιώς primary μένει η
  αποσυνδεδεμένη DP1 και ο Chrome παίρνει λάθος ρυθμό ανανέωσης: όλο το μενού
  (CSS και WebGL) έπεφτε στα ~24 fps αντί για 60. Μια φορά βρέθηκε και η έξοδος
  στα 23,98 Hz (μάλλον μετά από επανασύνδεση/αλλαγή οθόνης)· το `display.sh`
  τρέχει μόνο στην εκκίνηση. Έλεγχος: `xrandr | grep -E "primary|\*"`.
- **Αυτόματος ρυθμός ανανέωσης** (`Refresh` στο backend, βρόχος 2 s): όσο το mpv
  του Stremio παίζει (JSON IPC, `input-ipc-server` στο `config/mpv/mpv.conf`), η
  έξοδος παίρνει τον ρυθμό του βίντεο (23,976 → 23,98 Hz, 25 → 50, 29,97 → 59,94),
  αλλιώς 60 Hz. 24p σε 60 Hz = 3:2 pulldown, οι ταινίες «κομπιάζουν». Μετά από
  κάθε αλλαγή ξαναδηλώνεται η primary, αλλιώς ο Chrome έμενε στα ~25 fps.
  Στην LG: Filmmaker Mode (χωρίς TruMotion) → `audio-delay=0`.
- Το Stremio χάνει ~1 καρέ / 8 s (παρουσιάζει 23,85 αντί 23,976 fps· ίδιο με
  `video-sync=audio` και `display-resample`). Αιτία το GTK4 χωρίς compositor·
  πιθανή λύση compositor με vsync (picom), δεν δοκιμάστηκε.
- **HD 4000 μέσω HDMI: 4K/ultrawide μόνο στα 30 Hz** → ασυνεχές βίντεο. Η
  έξοδος κλειδώνεται σε 1080p@60 (`launcher/display.sh`)· η LG κάνει upscaling.
- **Tearing** (οριζόντιες γραμμές): ο `modesetting` δεν έχει TearFree →
  `xserver-xorg-video-intel` (SNA) με `TearFree` (`config/xorg/20-intel.conf`).
- **Stremio Flatpak (v1.x, GTK4 + WebKitGTK 6 + libmpv)**: χωρίς
  `xdg-desktop-portal(-gtk)` και χωρίς `DISPLAY` στο systemd user env, το
  WebKit μένει **μαύρο** και το παράθυρο αργεί ~50 s. Λευκό περίγραμμα GTK
  (solid-csd χωρίς compositor) → `config/gtk/stremio-gtk.css`. Ανοίγει μικρό και
  μετά μεγιστοποιείται → κανόνας Openbox `layer below` μέχρι να το φέρει το
  backend. Το Stremio διαβάζει `~/.config/mpv/mpv.conf` (`config/mpv/mpv.conf`).
- **Ανεμιστήρας**: χωρίς έλεγχο μένει στις 1800 στροφές και η CPU έφτανε τους
  92°C → `mbpfan` (`config/mbpfan/mbpfan.conf`, `./install.sh base_fan`). Με το
  μενού (HUD) σε ηρεμία: ~70°C, ~4500 στροφές. Θερμοκρασία/στροφές:
  `/sys/class/hwmon/hwmon1/temp1_input`, `/sys/devices/platform/applesmc.768/fan1_input`.
- **Ήχος HDMI**: το WirePlumber προτιμά το αναλογικό (εσωτερικό ηχείο) λόγω
  προτεραιότητας → `config/wireplumber/51-tvbox-hdmi.conf` (`device.profile =
  output:hdmi-stereo`, `device.restore-profile = false`). Χωρίς TV πέφτει στο αναλογικό.
- **Μέγεθος κειμένου Stremio**: το `gtk-xft-dpi` δεν επηρεάζει το WebKit και το
  `GDK_SCALE` είναι μόνο ακέραιο. Λύση: Ctrl+ μέσα στο Stremio (2 πατήματα ≈ 1,4×,
  6 αφίσες/σειρά)· το zoom το αποθηκεύει το ίδιο το Stremio στα δεδομένα του
  (`~/.var/app/com.stremio.Stremio/data`). Σε καθαρή εγκατάσταση ξαναγίνεται με το χέρι.
- **VA-API**: μόνο H.264/MPEG-2 (i965, `LIBVA_DRIVER_NAME=i965`). HEVC/VP9 στον
  επεξεργαστή: x265 1080p ≈ 1,2 πυρήνες, YouTube VP9 ≈ 1 πυρήνας — άνετα.
- **Ήχος/εικόνα**: στα 30 Hz η εικόνα καθυστερούσε· στα 60 Hz `audio-delay=0`.
  Στην LG ίσως χρειαστεί ξανά (και εικονίδιο εισόδου «PC»/Game Optimizer).
- **Ενσωματωμένο WiFi BCM4331**: `broadcom-sta-dkms` (`wl`), blacklist b43/ssb/bcma.
  Η προειδοποίηση «Unpatched return thunk» είναι ακίνδυνη.
- Tapo: χρειάζεται «Λογαριασμός κάμερας» από την εφαρμογή (όχι ο λογαριασμός
  TP-Link). Ο ήχος τους έχει ακανόνιστα timestamps → `--untimed --video-sync=desync`.
- **Χωρίς σήμα HDMI μετά από κρύα εκκίνηση** (2 φορές): το X έβλεπε την έξοδο
  συνδεδεμένη στα 1080p@60, η TV όχι. Λύση: `xrandr --output HDMI3 --off` και ξανά
  `--mode 1920x1080 --rate 60 --primary` — το κάνει πλέον πάντα το `display.sh`.
- Πεδίο κωδικού στο μενού: `type=text` με `-webkit-text-security`· με
  `type=password` ο Chrome βγάζει «αποθήκευση κωδικού» που δεν κλείνει με τηλεκοντρόλ.
- `rsync` από το Mac δεν κρατά το executable bit αν λείπει τοπικά· τα scripts
  πρέπει να είναι `chmod +x` στο repo.

## Κατάσταση και επόμενα

Ολοκληρωμένα: φάσεις 1 (βάση), 2 (γραφικά), 3 (εφαρμογές), 4 (launcher, backend,
Home, PiP, σελίδα κινητού). Εκκρεμούν:

- **Φάση 5 (φινίρισμα)**: power-on μετά από διακοπή ρεύματος (`setpci -s 0:1f.0
  0xa4.b=0` ως systemd service· το LPC είναι `00:1f.0 [8086:1e57]`, σήμερα `0x09`).
  Έγινε: αθόρυβη εκκίνηση (`./install.sh base_boot`: GRUB 0″ κρυφό,
  `config/grub/tvbox.cfg`, EFI timeout 0, `~/.hushlogin`). Μενού GRUB στην ανάγκη:
  αλλαγή από SSH (ή Option στο άναμμα για τον επιλογέα δίσκου του Mac).
- **Cosmote TV** (πλακίδιο υπάρχει, `type: url`): δοκιμή Widevine
  (`chrome://components`, `chrome://media-internals`). Χαμηλή προτεραιότητα.
- Με την **LG**: έλεγχος `audio-delay` (HDMI audio και 1080p@60 δουλεύουν).
- **Air mouse OOTDTY C120**: αντιστοίχιση κουμπιών με `sudo evtest` → `config/keys.yaml`.
- **Δεύτερη κάμερα**: ξανατρέχει το `setup.sh` (2 κάμερες → grid δίπλα-δίπλα).
- Δίκτυο: ο USB αντάπτορας (`wlxd037457e6bb8`, προφίλ `home-wifi-usb`) μπορεί
  να αφαιρεθεί· τότε το Mac mini μένει μόνο στο `192.168.2.9` (ενσωματωμένο,
  MAC `a8:86:dd:b2:ac:c1` — προτάθηκε κράτηση DHCP). Το ενσωματωμένο είναι πλέον
  στο 5 GHz (`VODAFONE_2.4-5G`).
- Μικρό: στο μενού, ένα ακίνητο ποντίκι πάνω σε πλακίδιο κλέβει την αρχική εστίαση.
