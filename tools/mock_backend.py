#!/usr/bin/env python3
"""Ψεύτικο backend για δοκιμή του UI στον Mac (χωρίς wmctrl, nmcli, κάμερες).

    python3 tools/mock_backend.py            → http://127.0.0.1:8090/
    python3 tools/mock_backend.py --port 9000

Σερβίρει το launcher/frontend/ (μενού στο /, κινητό στο /remote) και ψεύτικο
/api/* με τιμές που αλλάζουν λίγο. Η «κάμερα» είναι μια δοκιμαστική εικόνα
(tools/mock/cam.jpg) σε MJPEG, ώστε να δοκιμάζεται ο ίδιος κώδικας ροής.
"""
import argparse
import json
import math
import random
import time
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "launcher" / "frontend"
CAM = ROOT / "tools" / "mock" / "cam.jpg"

MIME = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
        ".jpg": "image/jpeg", ".json": "application/json; charset=utf-8", ".woff2": "font/woff2"}

APPS = [
    {"id": "stremio", "name": "Stremio", "icon": "stremio.svg", "color": "#6e4f72", "type": "command"},
    {"id": "youtube", "name": "YouTube", "icon": "youtube.svg", "color": "#a8432f", "type": "command"},
    {"id": "spotify", "name": "Spotify", "icon": "spotify.svg", "color": "#3f7a5c", "type": "command"},
    {"id": "browser", "name": "Browser", "icon": "browser.svg", "color": "#4f6b78", "type": "command"},
    {"id": "cameras", "name": "Κάμερες", "icon": "camera.svg", "color": "#5e7a4c", "type": "command"},
    {"id": "cosmote", "name": "Cosmote TV", "icon": "tv.svg", "color": "#3f6f68", "type": "url"},
    {"id": "settings", "name": "Ρυθμίσεις", "icon": "settings.svg", "color": "#6a5c4e", "type": "internal"},
]

state = {"volume": 35, "muted": False}


def weather():
    today = date.today()
    days = [(today + timedelta(d)).isoformat() for d in range(5)]
    return {
        "place": "Θεσσαλονίκη",
        "current": {"temperature_2m": 14.6, "relative_humidity_2m": 68, "wind_speed_10m": 11.3,
                    "weather_code": 2, "is_day": 1 if 7 <= datetime.now().hour < 17 else 0,
                    "cloud_cover": 35},
        "daily": {"time": days, "weather_code": [2, 61, 3, 0, 1],
                  "temperature_2m_max": [16.2, 13.1, 12.4, 15.0, 17.3],
                  "temperature_2m_min": [8.4, 9.0, 7.1, 6.2, 7.9],
                  "sunrise": [d + "T07:24" for d in days], "sunset": [d + "T17:01" for d in days]},
    }


def status():
    t = time.time()
    return {"volume": state["volume"], "muted": state["muted"], "output": "TV (HDMI)",
            "wifi": {"ssid": "VODAFONE_2.4", "signal": 72 + int(4 * math.sin(t / 7))},
            "cpu": max(2, int(9 + 6 * math.sin(t / 5) + random.random() * 4)),
            "temp": 47 + int(2 * math.sin(t / 11))}


class Handler(BaseHTTPRequestHandler):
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
        try:
            return json.loads(self.rfile.read(n)) if n else {}
        except json.JSONDecodeError:
            return {}

    def _cam(self):
        frame = CAM.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "multipart/x-mixed-replace;boundary=ffmpeg")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            while True:
                self.wfile.write(b"--ffmpeg\r\nContent-Type: image/jpeg\r\nContent-Length: %d\r\n\r\n" % len(frame))
                self.wfile.write(frame + b"\r\n")
                self.wfile.flush()
                time.sleep(1 / 15)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_GET(self):
        path = urlparse(self.path).path
        api = {
            "/api/apps": lambda: APPS,
            "/api/state": lambda: {"current": None, "pip": False, "cameras": 1,
                                   "ip": "192.168.2.9", "port": 8080, **state},
            "/api/volume": lambda: state,
            "/api/spotify": spotify,
            "/api/ui": lambda: ui_seq,
            "/api/status": status,
            "/api/weather": weather,
            "/api/wifi": lambda: (time.sleep(0.8), WIFI)[1],
        }
        if path in api:
            return self._json(api[path]())
        if path == "/mock/art.jpg":
            data = CAM.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if path.startswith("/api/cam/"):
            return self._cam()

        rel, bases = path.lstrip("/") or "index.html", [FRONTEND]
        if path in ("/remote", "/remote/"):
            rel = "remote.html"
        if rel.endswith("/"):
            rel += "index.html"
        for base in bases:
            f = (base / rel).resolve()
            if base in f.parents and f.is_file():
                data = f.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", MIME.get(f.suffix, "application/octet-stream"))
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                self.wfile.write(data)
                return
        self._json({"error": "not found"}, 404)

    def do_POST(self):
        path = urlparse(self.path).path
        body = self._body()
        print("POST", path, body, flush=True)
        if path == "/api/volume":
            if body.get("mute") == "toggle":
                state["muted"] = not state["muted"]
            state["volume"] = max(0, min(100, state["volume"] + int(body.get("delta", 0))))
            return self._json(state)
        if path == "/api/settings":
            ui_seq["settings"] += 1
        if path == "/api/spotify":
            a = body.get("action")
            if a == "play-pause":
                spot["status"] = "Paused" if spot["status"] == "Playing" else "Playing"
            elif a == "pause" and spot["status"] == "Playing":
                spot["status"] = "Paused"
            elif a in ("next", "previous"):
                spot["i"] = (spot["i"] + (1 if a == "next" else -1)) % len(TRACKS)
                spot["t0"] = time.time()
            return self._json(spotify())
        if path == "/api/wifi/connect":
            time.sleep(2)
            ok = body.get("password") != "wrong"
            if ok:
                for n in WIFI:
                    n["active"] = n["ssid"] == body.get("ssid")
            return self._json({"ok": ok})
        self._json({"ok": True})


ui_seq = {"settings": 0}

# Spotify: SPOTIFY_OFF=1 → «δεν παίζει τίποτα».
TRACKS = [("Blinding Lights", "The Weeknd", "After Hours", 200000),
          ("Συννεφιασμένη Κυριακή", "Βασίλης Τσιτσάνης", "Τα Τραγούδια", 185000)]
spot = {"status": "Playing", "i": 0, "t0": time.time() - 72}


def spotify():
    import os
    if os.environ.get("SPOTIFY_OFF"):
        return {"status": "Stopped"}
    title, artist, album, length = TRACKS[spot["i"]]
    pos = int((time.time() - spot["t0"]) * 1000) % length
    return {"status": spot["status"], "title": title, "artist": artist, "album": album,
            "art": "/mock/art.jpg", "length": length, "position": pos}


WIFI = [{"ssid": "VODAFONE_2.4", "active": True, "signal": 72, "secure": True},
        {"ssid": "VODAFONE_2.4-5G", "active": False, "signal": 58, "secure": True},
        {"ssid": "Γειτονας", "active": False, "signal": 31, "secure": True},
        {"ssid": "Cosmote-Guest", "active": False, "signal": 22, "secure": False}]


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=8090)
    a = p.parse_args()
    print(f"http://127.0.0.1:{a.port}/  (κινητό: /remote)", flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()
