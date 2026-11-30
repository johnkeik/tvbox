#!/usr/bin/env python3
"""tvbox backend: σερβίρει το μενού και τη σελίδα κινητού, ανοίγει/κλείνει
εφαρμογές, ελέγχει ένταση, WiFi, PiP κάμερας και τροφοδοσία.

Τρέχει ως systemd user service (tvbox-backend) στη θύρα 8080 σε όλο το
τοπικό δίκτυο (χωρίς PIN — απόφαση του χρήστη). Μόνο βιβλιοθήκη Python +
python3-yaml. Τα παράθυρα τα χειρίζεται με wmctrl/xdotool στο DISPLAY :0.
"""

import json
import os
import re
import shlex
import signal
import socket
import subprocess
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import urllib.parse
from urllib.parse import urlparse

import yaml

REPO = Path(__file__).resolve().parents[2]
FRONTEND = REPO / "launcher" / "frontend"
APPS_FILE = REPO / "apps.yaml"
CAMERAS_ENV = Path("/etc/tvbox/cameras.env")
PORT = int(os.environ.get("TVBOX_PORT", "8080"))
LAUNCHER_WINDOW = r"tvbox-launcher"
PIP_TITLE = "tvbox-pip"

# Widget καιρού στην αρχική (Open-Meteo, χωρίς κλειδί).
WEATHER_PLACE = {"name": "Θεσσαλονίκη", "lat": 40.6403, "lon": 22.9439}
WEATHER_TTL = 600

os.environ.setdefault("DISPLAY", ":0")


def log(*a):
    print(*a, flush=True)


def run(cmd, timeout=10, **kw):
    """Τρέχει εντολή, επιστρέφει stdout (ή "" σε αποτυχία)."""
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, **kw)
        return r.stdout
    except (subprocess.SubprocessError, OSError) as e:
        log("run failed:", cmd, e)
        return ""


# --------------------------------------------------------------------------
# Παράθυρα (wmctrl/xdotool)
# --------------------------------------------------------------------------

def windows():
    """[(id, 'class title')] όλων των παραθύρων που διαχειρίζεται το Openbox."""
    out = []
    for line in run(["wmctrl", "-lx"]).splitlines():
        parts = line.split(None, 4)
        if len(parts) >= 3:
            title = parts[4] if len(parts) > 4 else ""
            out.append((parts[0], f"{parts[2]} {title}"))
    return out


def find_windows(pattern):
    rx = re.compile(pattern)
    return [wid for wid, desc in windows() if rx.search(desc)]


def activate(wid, maximize=True):
    if maximize:
        run(["wmctrl", "-i", "-r", wid, "-b", "add,maximized_vert,maximized_horz"])
    run(["wmctrl", "-i", "-r", wid, "-b", "remove,hidden"])
    run(["wmctrl", "-i", "-r", wid, "-b", "remove,below"])
    run(["wmctrl", "-i", "-a", wid])


def minimize(wid):
    run(["xdotool", "windowminimize", str(int(wid, 16))])


def close_window(wid):
    run(["wmctrl", "-i", "-c", wid])


def active_window_desc():
    wid = run(["xdotool", "getactivewindow"]).strip()
    if not wid:
        return ""
    hexid = f"0x{int(wid):08x}"
    for w, desc in windows():
        if int(w, 16) == int(hexid, 16):
            return desc
    return ""


def show_launcher():
    for wid in find_windows(LAUNCHER_WINDOW):
        activate(wid)
    raise_pip()


# --------------------------------------------------------------------------
# Εφαρμογές
# --------------------------------------------------------------------------

class Apps:
    def __init__(self):
        self.lock = threading.RLock()
        self.procs = {}          # id → Popen
        self.current = None      # id της εφαρμογής που είναι μπροστά
        self.load()

    def load(self):
        data = yaml.safe_load(APPS_FILE.read_text(encoding="utf-8")) or {}
        self.apps = []
        for a in data.get("apps", []):
            a = dict(a)
            a.setdefault("maximize", True)
            if a["type"] == "url" and "window" not in a:
                a["window"] = f"tvbox-{a['id']}"
            self.apps.append(a)
        self.by_id = {a["id"]: a for a in self.apps}

    def public(self):
        keys = ("id", "name", "icon", "color", "type")
        return [{k: a.get(k) for k in keys} for a in self.apps if a.get("tile", True)]

    def command(self, app):
        if app["type"] == "url":
            return [str(REPO / "launcher/apps/chrome-app.sh"), app["id"], app["url"]]
        cmd = shlex.split(app["command"])
        if not cmd[0].startswith("/"):
            cmd[0] = str(REPO / cmd[0])
        return cmd

    def running(self, app_id):
        p = self.procs.get(app_id)
        if p and p.poll() is None:
            return True
        app = self.by_id[app_id]
        return bool(app.get("window") and find_windows(app["window"]))

    def start(self, app_id, background=False):
        app = self.by_id[app_id]
        log("start", app_id, "(background)" if background else "")
        self.procs[app_id] = subprocess.Popen(
            self.command(app), cwd=REPO, start_new_session=True,
            stdout=open(LOGDIR / f"{app_id}.log", "w"), stderr=subprocess.STDOUT)
        threading.Thread(target=self._on_window, args=(app, background), daemon=True).start()

    def _on_window(self, app, background, timeout=90):
        """Περιμένει το παράθυρο της εφαρμογής και το μεγιστοποιεί/κρύβει."""
        pattern = app.get("window")
        if not pattern:
            return
        end = time.time() + timeout
        while time.time() < end:
            ws = find_windows(pattern)
            if ws:
                time.sleep(1.0)  # άφησε το toolkit να τελειώσει το map/resize
                for wid in find_windows(pattern):
                    if background and self.current != app["id"]:
                        minimize(wid)
                    else:
                        activate(wid, app["maximize"])
                if not background or self.current == app["id"]:
                    raise_pip()
                return
            time.sleep(0.5)
        log("window timeout", app["id"])

    def launch(self, app_id):
        with self.lock:
            app = self.by_id[app_id]
            if app["type"] == "internal":
                return
            camstream.stop_all()  # το μενού κρύβεται· η κάμερα μένει ελεύθερη
            if app_id != "spotify":
                spotify_cmd("pause")  # εφαρμογή με ήχο → παύση της μουσικής (όχι αυτόματη συνέχεια)
            if self.current and self.current != app_id:
                self._leave(self.current)
            self.current = app_id
            ws = find_windows(app["window"]) if app.get("window") else []
            if ws:
                for wid in ws:
                    activate(wid, app["maximize"])
                raise_pip()
            else:
                self.start(app_id)

    def _leave(self, app_id):
        app = self.by_id[app_id]
        if app.get("keep_alive"):
            ws = find_windows(app["window"])
            for wid in ws:
                # Esc βγάζει το YouTube από την αναπαραγωγή πριν κρυφτεί.
                run(["xdotool", "key", "--window", str(int(wid, 16)), "Escape"])
                minimize(wid)
            cast.mark_hidden()
        else:
            self.stop(app_id)

    def stop(self, app_id):
        app = self.by_id[app_id]
        log("stop", app_id)
        if app.get("close"):
            run(shlex.split(app["close"]))
        p = self.procs.pop(app_id, None)
        if p and p.poll() is None:
            try:
                os.killpg(p.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
        if app.get("window"):
            for wid in find_windows(app["window"]):
                close_window(wid)

    def home(self):
        with self.lock:
            if self.current:
                self._leave(self.current)
            self.current = None
            show_launcher()

    def autostart(self):
        for a in self.apps:
            if a.get("background") and not self.running(a["id"]):
                self.start(a["id"], background=True)


# --------------------------------------------------------------------------
# YouTube cast: όταν το κρυφό YouTube αρχίσει να παίζει ήχο → μπροστά
# --------------------------------------------------------------------------

class Cast:
    APP = "youtube"

    def __init__(self):
        self.was_playing = True  # μην «πεταχτεί» στην εκκίνηση

    def mark_hidden(self):
        self.was_playing = True  # μόνο νέα αναπαραγωγή (μετά από σιωπή) το φέρνει μπροστά

    def _pids_of(self, root):
        """Όλα τα PIDs του δέντρου διεργασιών κάτω από το root."""
        children = {}
        for d in Path("/proc").iterdir():
            if d.name.isdigit():
                try:
                    ppid = int((d / "stat").read_text().rsplit(")", 1)[1].split()[1])
                    children.setdefault(ppid, []).append(int(d.name))
                except (OSError, IndexError, ValueError):
                    pass
        out, stack = set(), [root]
        while stack:
            p = stack.pop()
            out.add(p)
            stack.extend(children.get(p, []))
        return out

    def playing(self):
        p = apps.procs.get(self.APP)
        if not p or p.poll() is not None:
            return False
        pids = self._pids_of(p.pid)
        try:
            nodes = json.loads(run(["pw-dump"], timeout=5) or "[]")
        except json.JSONDecodeError:
            return False
        for n in nodes:
            info = n.get("info") or {}
            props = info.get("props") or {}
            if props.get("media.class") == "Stream/Output/Audio" and info.get("state") == "running":
                try:
                    if int(props.get("application.process.id", -1)) in pids:
                        return True
                except ValueError:
                    pass
        return False

    def tick(self):
        if apps.current == self.APP:
            self.was_playing = True
            return
        now = self.playing()
        if now and not self.was_playing:
            log("cast detected → YouTube μπροστά")
            apps.launch(self.APP)
        self.was_playing = now


# --------------------------------------------------------------------------
# PiP κάμερας
# --------------------------------------------------------------------------

class Pip:
    def __init__(self):
        self.proc = None
        self.cam = 1

    def count(self):
        try:
            for line in CAMERAS_ENV.read_text().splitlines():
                if line.startswith("CAM_COUNT="):
                    return int(line.split("=", 1)[1].strip("'\""))
        except (OSError, ValueError):
            pass
        return 0

    def active(self):
        return self.proc is not None and self.proc.poll() is None

    def _start(self):
        self.proc = subprocess.Popen(
            [str(REPO / "launcher/cameras/cam.sh"), str(self.cam), "sd", "pip"],
            cwd=REPO, start_new_session=True,
            stdout=open(LOGDIR / "pip.log", "w"), stderr=subprocess.STDOUT)

    def _stop(self):
        if self.active():
            os.killpg(self.proc.pid, signal.SIGTERM)
        self.proc = None
        for wid in find_windows(PIP_TITLE):
            close_window(wid)

    def toggle(self):
        if not self.count():
            return
        if self.active():
            self._stop()
        else:
            self._start()

    def next(self):
        n = self.count()
        if not n:
            return
        self.cam = self.cam % n + 1
        if self.active():
            self._stop()
            self._start()


# --------------------------------------------------------------------------
# Ζωντανή εικόνα κάμερας για το widget της αρχικής (MJPEG μέσω ffmpeg)
# --------------------------------------------------------------------------

class CamStream:
    """RTSP (stream2, SD) → MJPEG. Σερβίρεται μόνο στο 127.0.0.1 (το μενού),
    ποτέ στο LAN: η κάμερα είναι babycam και το backend δεν έχει PIN.
    Ο κωδικός πάει στο ffmpeg μέσω αρχείου ffconcat 600, όχι στη γραμμή εντολών."""

    def __init__(self):
        self.lock = threading.Lock()
        self.procs = set()

    def _creds(self, n):
        # Το cameras.env είναι γραμμένο με printf %q → το διαβάζει το bash.
        # Οι τιμές έρχονται από stdout (όχι argv), χωρισμένες με \0.
        script = f'. {shlex.quote(str(CAMERAS_ENV))}; printf "%s\\0" "$CAM_USER" "$CAM_PASS" "$CAM{int(n)}_HOST"'
        out = run(["bash", "-c", script])
        parts = out.split("\0")
        if len(parts) < 3 or not parts[2]:
            return None
        return parts[0], parts[1], parts[2]

    @staticmethod
    def _kill(p):
        """SIGTERM και, αν το ffmpeg κολλήσει (π.χ. σε γεμάτο pipe), SIGKILL."""
        if p.poll() is not None:
            return
        try:
            os.killpg(p.pid, signal.SIGTERM)
        except ProcessLookupError:
            return

        def reap():
            try:
                p.wait(3)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(p.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                p.wait()
        threading.Thread(target=reap, daemon=True).start()

    def stop_all(self):
        with self.lock:
            procs, self.procs = self.procs, set()
        for p in procs:
            self._kill(p)

    def serve(self, handler, n):
        creds = self._creds(n)
        if not creds:
            return handler._json({"error": "no camera"}, 404)
        self.stop_all()  # ένα widget, μία ροή (και οι Tapo δέχονται λίγες συνδέσεις)
        user, password, host = (urllib.parse.quote(c, safe="") for c in creds)
        rundir = Path(os.environ.get("XDG_RUNTIME_DIR") or "/tmp")
        conf = rundir / f"tvbox-widget-{os.getpid()}-{threading.get_ident()}.ffconcat"
        fd = os.open(conf, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write("ffconcat version 1.0\n"
                    f"file 'rtsp://{user}:{password}@{host}:554/stream2'\n"
                    "option rtsp_transport tcp\n"
                    "option probesize 65536\n"
                    "option analyzeduration 1000000\n")
        del password, creds
        cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostdin",
               "-f", "concat", "-safe", "0", "-protocol_whitelist", "file,rtsp,rtp,tcp,udp",
               "-fflags", "nobuffer", "-flags", "low_delay", "-i", str(conf),
               # Οι Tapo έχουν ακανόνιστα timestamps· στο MJPEG δεν μετράνε.
               "-an", "-vf", "setpts=N/(15*TB)", "-fps_mode", "passthrough",
               "-c:v", "mjpeg", "-q:v", "5", "-f", "mpjpeg", "-"]
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, start_new_session=True,
                             stderr=open(LOGDIR / "widget-cam.log", "w"))
        with self.lock:
            self.procs.add(p)
        try:
            handler.send_response(200)
            handler.send_header("Content-Type", "multipart/x-mixed-replace;boundary=ffmpeg")
            handler.send_header("Cache-Control", "no-store")
            handler.send_header("Connection", "close")
            handler.end_headers()
            first = True
            while True:
                chunk = p.stdout.read1(65536)
                if not chunk:
                    break
                if first:
                    conf.unlink(missing_ok=True)  # το ffmpeg το έχει ήδη διαβάσει
                    first = False
                handler.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass
        finally:
            conf.unlink(missing_ok=True)
            p.stdout.close()  # αλλιώς το ffmpeg μένει μπλοκαρισμένο στο write
            self._kill(p)
            with self.lock:
                self.procs.discard(p)
            handler.close_connection = True


# --------------------------------------------------------------------------
# Καιρός (Open-Meteo), με cache ώστε το μενού να ανοίγει αμέσως
# --------------------------------------------------------------------------

class Weather:
    def __init__(self):
        self.lock = threading.Lock()
        self.data = None
        self.at = 0.0

    def url(self):
        q = {
            "latitude": WEATHER_PLACE["lat"], "longitude": WEATHER_PLACE["lon"],
            "timezone": "Europe/Athens", "forecast_days": 5, "wind_speed_unit": "kmh",
            "current": "temperature_2m,apparent_temperature,relative_humidity_2m,"
                       "weather_code,cloud_cover,wind_speed_10m,is_day",
            "hourly": "temperature_2m,weather_code,precipitation_probability,is_day",
            "daily": "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset",
        }
        return "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(q)

    def get(self):
        with self.lock:
            if self.data and time.time() - self.at < WEATHER_TTL:
                return self.data
            try:
                req = urllib.request.Request(self.url(), headers={"User-Agent": "tvbox"})
                with urllib.request.urlopen(req, timeout=8) as r:
                    data = json.loads(r.read())
                data["place"] = WEATHER_PLACE["name"]
                self.data, self.at = data, time.time()
            except (OSError, ValueError) as e:
                log("weather:", e)
                if not self.data:
                    return None
            return self.data


def raise_pip():
    for wid in find_windows(PIP_TITLE):
        run(["wmctrl", "-i", "-r", wid, "-b", "add,above"])
        run(["xdotool", "windowraise", str(int(wid, 16))])


# --------------------------------------------------------------------------
# Ήχος / WiFi / τροφοδοσία
# --------------------------------------------------------------------------

SINK = "@DEFAULT_AUDIO_SINK@"


def volume_get():
    out = run(["wpctl", "get-volume", SINK])  # "Volume: 0.40 [MUTED]"
    m = re.search(r"([\d.]+)", out)
    return {"volume": round(float(m.group(1)) * 100) if m else 0, "muted": "MUTED" in out}


def volume_set(body):
    if "delta" in body:
        d = int(body["delta"])
        run(["wpctl", "set-volume", "-l", "1.0", SINK, f"{abs(d)}%{'+' if d > 0 else '-'}"])
        run(["wpctl", "set-mute", SINK, "0"])
    if "volume" in body:
        run(["wpctl", "set-volume", "-l", "1.0", SINK, f"{int(body['volume'])}%"])
    if "mute" in body:
        run(["wpctl", "set-mute", SINK, "toggle" if body["mute"] == "toggle" else str(int(bool(body["mute"])))])
    return volume_get()


# --------------------------------------------------------------------------
# Μπάρα κατάστασης της αρχικής: έξοδος ήχου, WiFi, CPU
# --------------------------------------------------------------------------

_cpu_prev = None


def cpu_percent():
    """Χρήση CPU από το /proc/stat, ανάμεσα σε δύο διαδοχικές κλήσεις."""
    global _cpu_prev
    try:
        f = [int(x) for x in Path("/proc/stat").read_text().split("\n", 1)[0].split()[1:]]
    except (OSError, ValueError):
        return None
    idle, total = f[3] + f[4], sum(f)
    prev, _cpu_prev = _cpu_prev, (idle, total)
    if not prev or total == prev[1]:
        return None
    return round(100 * (1 - (idle - prev[0]) / (total - prev[1])))


def cpu_temp():
    for h in Path("/sys/class/hwmon").glob("hwmon*"):
        try:
            if (h / "name").read_text().strip() == "coretemp":
                return round(int((h / "temp1_input").read_text()) / 1000)
        except (OSError, ValueError):
            continue
    return None


def audio_output():
    out = run(["wpctl", "inspect", SINK])
    m = re.search(r'node\.description = "([^"]*)"', out)
    desc = m.group(1) if m else ""
    name = re.search(r'node\.name = "([^"]*)"', out)
    hdmi = "hdmi" in (name.group(1) if name else "").lower() or "HDMI" in desc
    return {"output": "TV (HDMI)" if hdmi else "Αναλογική", "output_raw": desc}


def wifi_active():
    out = run(["nmcli", "-t", "-f", "ACTIVE,SIGNAL,SSID", "device", "wifi", "list", "--rescan", "no"])
    best = None
    for line in out.splitlines():
        f = nm_split(line)
        if len(f) >= 3 and f[0] == "yes":
            n = {"ssid": f[2], "signal": int(f[1] or 0)}
            if not best or n["signal"] > best["signal"]:
                best = n
    return best


def status():
    return {**volume_get(), **audio_output(), "wifi": wifi_active(),
            "cpu": cpu_percent(), "temp": cpu_temp()}


# Spotify (επίσημος client, κρυφός στο παρασκήνιο· apps.yaml) μέσω MPRIS με το playerctl.
SPOTIFY_FMT = "\t".join(["{{status}}", "{{xesam:title}}", "{{artist}}", "{{album}}",
                         "{{mpris:artUrl}}", "{{mpris:length}}", "{{position}}"])


def spotify_state():
    out = run(["playerctl", "-p", "spotify", "metadata", "--format", SPOTIFY_FMT], timeout=3)
    f = out.rstrip("\n").split("\t")
    if len(f) < 7 or not f[1]:
        return {"status": "Stopped"}
    num = lambda v: int(v) // 1000 if v.isdigit() else 0   # μs → ms
    return {"status": f[0], "title": f[1], "artist": f[2], "album": f[3], "art": f[4],
            "length": num(f[5]), "position": num(f[6])}


def spotify_cmd(action):
    if action in ("play-pause", "pause", "play", "next", "previous"):
        run(["playerctl", "-p", "spotify", action], timeout=3)


def nm_split(line):
    """Χωρίζει γραμμή `nmcli -t` στα ':' που δεν είναι escaped."""
    return [f.replace("\\:", ":") for f in re.split(r"(?<!\\):", line)]


def wifi_list():
    out = run(["nmcli", "-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "device", "wifi", "list", "--rescan", "auto"], timeout=20)
    nets = {}
    for line in out.splitlines():
        f = nm_split(line)
        if len(f) < 4 or not f[1]:
            continue
        ssid = f[1]
        n = {"ssid": ssid, "active": f[0] == "*", "signal": int(f[2] or 0), "secure": bool(f[3])}
        if ssid not in nets or n["active"] or n["signal"] > nets[ssid]["signal"]:
            nets[ssid] = n
    return sorted(nets.values(), key=lambda n: (not n["active"], -n["signal"]))


def wifi_connect(body):
    ssid = body["ssid"]
    cmd = ["sudo", "nmcli", "device", "wifi", "connect", ssid]
    if body.get("password"):
        cmd += ["password", body["password"]]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=45)
        return {"ok": r.returncode == 0, "message": (r.stdout + r.stderr).strip()}
    except subprocess.TimeoutExpired:
        return {"ok": False, "message": "Λήξη χρόνου σύνδεσης"}


def local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("192.0.2.1", 9))  # δεν στέλνει τίποτα· απλώς διαλέγει interface
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


# --------------------------------------------------------------------------
# Πλήκτρα / κείμενο προς την ενεργή εφαρμογή (σελίδα κινητού)
# --------------------------------------------------------------------------

REMOTE_KEYS = {"up": "Up", "down": "Down", "left": "Left", "right": "Right",
               "ok": "Return", "back": "Escape", "space": "space", "backspace": "BackSpace",
               "playpause": "XF86AudioPlay"}


# Αιτήματα του κινητού προς το μενού (π.χ. «άνοιξε τις Ρυθμίσεις»): μετρητής που
# το μενού διαβάζει από το /api/ui όσο έχει εστίαση.
ui_seq = {"settings": 0}


def send_key(name):
    if name in REMOTE_KEYS:
        run(["xdotool", "key", "--clearmodifiers", REMOTE_KEYS[name]])


def type_text(text):
    run(["xdotool", "type", "--clearmodifiers", "--delay", "40", "--", text], timeout=60)


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------

MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
        ".json": "application/json; charset=utf-8", ".ico": "image/x-icon", ".woff2": "font/woff2",
        ".jpg": "image/jpeg"}


class Handler(BaseHTTPRequestHandler):
    server_version = "tvbox"

    def log_message(self, fmt, *args):
        pass

    def _json(self, obj, code=200):
        data = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not n:
            return {}
        try:
            return json.loads(self.rfile.read(n))
        except json.JSONDecodeError:
            return {}

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/apps":
            return self._json(apps.public())
        if path == "/api/state":
            return self._json({"current": apps.current, "pip": pip.active(),
                               "cameras": pip.count(), "ip": local_ip(), "port": PORT,
                               **volume_get()})
        if path == "/api/volume":
            return self._json(volume_get())
        if path == "/api/spotify":
            return self._json(spotify_state())
        if path == "/api/ui":
            return self._json(ui_seq)
        if path == "/api/wifi":
            return self._json(wifi_list())
        if path == "/api/status":
            return self._json(status())
        if path == "/api/weather":
            w = weather.get()
            return self._json(w) if w else self._json({"error": "unavailable"}, 503)
        m = re.fullmatch(r"/api/cam/(\d)\.mjpg", path)
        if m:
            if self.client_address[0] not in ("127.0.0.1", "::1"):
                return self._json({"error": "local only"}, 403)
            return camstream.serve(self, m.group(1))
        rel = "remote.html" if path in ("/remote", "/remote/") else path.lstrip("/") or "index.html"
        f = (FRONTEND / rel).resolve()
        if FRONTEND not in f.parents or not f.is_file():
            return self._json({"error": "not found"}, 404)
        data = f.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(f.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        path = urlparse(self.path).path
        b = self._body()
        try:
            if path == "/api/launch":
                apps.launch(b["id"])
            elif path == "/api/home":
                apps.home()
            elif path == "/api/settings":
                apps.home()
                ui_seq["settings"] += 1
            elif path == "/api/back":
                send_key("back")
            elif path == "/api/key":
                send_key(b.get("key", ""))
            elif path == "/api/type":
                type_text(b.get("text", ""))
            elif path == "/api/volume":
                return self._json(volume_set(b))
            elif path == "/api/spotify":
                spotify_cmd(b.get("action", ""))
                time.sleep(0.3)   # να προλάβει το MPRIS να ενημερωθεί
                return self._json(spotify_state())
            elif path == "/api/wifi/connect":
                return self._json(wifi_connect(b))
            elif path == "/api/pip/toggle":
                pip.toggle()
            elif path == "/api/pip/next":
                pip.next()
            elif path == "/api/power":
                action = b.get("action")
                if action in ("reboot", "poweroff"):
                    self._json({"ok": True})
                    subprocess.Popen(["sudo", "systemctl", action])
                    return
                return self._json({"error": "bad action"}, 400)
            elif path == "/api/reload":
                apps.load()
            elif path == "/api/log":      # μετρήσεις από το UI (π.χ. fps στη λειτουργία stats)
                log("ui:", json.dumps(b, ensure_ascii=False)[:300])
            else:
                return self._json({"error": "not found"}, 404)
        except KeyError as e:
            return self._json({"error": f"missing {e}"}, 400)
        self._json({"ok": True})


# --------------------------------------------------------------------------
# Ρυθμός ανανέωσης: ίδιος με το βίντεο που παίζει (24p → 23,98 Hz κ.λπ.),
# αλλιώς 60 Hz. Με 24 καρέ σε 60 Hz κάθε καρέ μένει εναλλάξ 3 και 2 ανανεώσεις
# (3:2 pulldown) και οι ταινίες «κομπιάζουν». Ο Chrome (μενού) θέλει 60 Hz.
# Τα fps έρχονται από το mpv του Stremio (input-ipc-server στο config/mpv/mpv.conf).
# --------------------------------------------------------------------------

MPV_SOCK = Path(os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")) / "stremio" / "mpv.sock"
VIDEO_MODE = os.environ.get("TVBOX_MODE", "1920x1080")
DEFAULT_RATE = "60.00"
# fps βίντεο → ρυθμός οθόνης (όπως τον γράφει το xrandr)
RATE_FOR_FPS = [(23.976, "23.98"), (24.0, "24.00"), (25.0, "50.00"), (29.97, "59.94"),
                (30.0, "60.00"), (50.0, "50.00"), (59.94, "59.94"), (60.0, "60.00")]


def mpv_get(prop):
    """Ιδιότητα του mpv του Stremio (JSON IPC), ή None."""
    try:
        with socket.socket(socket.AF_UNIX) as s:
            s.settimeout(1)
            s.connect(str(MPV_SOCK))
            s.sendall(json.dumps({"command": ["get_property", prop], "request_id": 7}).encode() + b"\n")
            buf = b""
            while True:
                chunk = s.recv(4096)
                if not chunk:
                    return None
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    msg = json.loads(line)
                    if msg.get("request_id") == 7:
                        return msg.get("data") if msg.get("error") == "success" else None
    except (OSError, ValueError):
        return None


class Refresh:
    def __init__(self):
        self.want = None
        self.count = 0

    @staticmethod
    def output():
        """(έξοδος, τρέχων ρυθμός, διαθέσιμοι ρυθμοί) για τη λειτουργία VIDEO_MODE."""
        name = None
        for line in run(["xrandr", "--current"]).splitlines():
            if " connected" in line:
                name = line.split()[0]
            elif name and line.split()[:1] == [VIDEO_MODE]:
                rates = re.findall(r"([\d.]+)(\*?)\+?", line.split(None, 1)[1])
                cur = next((r for r, star in rates if star), None)
                return name, cur, [r for r, _ in rates]
        return None, None, []

    @staticmethod
    def target():
        # Το Stremio κλείνει με το Home (δεν είναι keep_alive): αν το mpv του παίζει
        # αρχείο, είναι μπροστά. (Όχι apps.current: χάνεται σε επανεκκίνηση του backend.)
        if mpv_get("idle-active") is False:
            fps = mpv_get("container-fps")
            if isinstance(fps, (int, float)):
                for f, rate in RATE_FOR_FPS:
                    if abs(fps - f) < 0.02:
                        return rate
        return DEFAULT_RATE

    def tick(self):
        name, cur, rates = self.output()
        if not name or cur is None:
            return
        want = self.target()
        if want not in rates:
            want = DEFAULT_RATE if DEFAULT_RATE in rates else cur
        if abs(float(want) - float(cur)) < 0.005:
            self.want, self.count = None, 0
            return
        # Για βίντεο: ίδιος στόχος σε 2 γύρους (≈4 s), ώστε να μη μαυρίζει η οθόνη
        # σε κάθε σύντομη παύση. Για επιστροφή στα 60 Hz (μενού): αμέσως.
        if want != self.want:
            self.want, self.count = want, 0
        self.count += 1
        if self.count < (1 if want == DEFAULT_RATE else 2):
            return
        log(f"refresh: {cur} → {want} Hz ({name})")
        run(["xrandr", "--output", name, "--mode", VIDEO_MODE, "--rate", want])
        # Ο Chrome (μενού) δεν παίρνει πάντα τον νέο ρυθμό από την αλλαγή λειτουργίας
        # (έμενε στα ~25 fps μετά από 23,98 → 60 Hz). Ένα δεύτερο γεγονός RandR λίγο
        # μετά, η επαναδήλωση της primary, τον κάνει να τον ξαναδιαβάσει.
        time.sleep(1.5)
        run(["xrandr", "--output", name, "--primary"])
        self.want, self.count = None, 0


def background_loop():
    started = False
    while True:
        try:
            if not started and find_windows(LAUNCHER_WINDOW):
                apps.autostart()  # μόλις ανέβει το X και το μενού
                started = True
            if started:
                cast.tick()
                refresh.tick()
                if pip.active():
                    raise_pip()
        except Exception as e:  # noqa: BLE001 — ο βρόχος δεν πρέπει να πεθάνει
            log("loop error:", e)
        time.sleep(2)


LOGDIR = Path.home() / ".local/share/tvbox"
LOGDIR.mkdir(parents=True, exist_ok=True)
apps = Apps()
cast = Cast()
refresh = Refresh()
pip = Pip()
camstream = CamStream()
weather = Weather()

if __name__ == "__main__":
    threading.Thread(target=background_loop, daemon=True).start()
    log(f"tvbox backend στη θύρα {PORT}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
