#!/usr/bin/env python3
"""tvbox-keys: πιάνει καθολικά πλήκτρα (Home, Back, PiP, ένταση) από ΟΛΕΣ τις
συσκευές εισόδου με python-evdev και καλεί το backend.

Δεν «αρπάζει» (grab) τις συσκευές: τα υπόλοιπα πλήκτρα φτάνουν κανονικά στις
εφαρμογές. Νέες συσκευές (π.χ. air mouse) εντοπίζονται αυτόματα.
Αντιστοιχίσεις: config/keys.yaml. Ο χρήστης πρέπει να είναι στην ομάδα input.
"""

import asyncio
import json
import urllib.request
from pathlib import Path

import evdev
import yaml
from evdev import ecodes

REPO = Path(__file__).resolve().parents[2]
BACKEND = "http://127.0.0.1:8080"

ACTIONS = {
    "home": ("/api/home", None),
    "back": ("/api/back", None),
    "pip_toggle": ("/api/pip/toggle", None),
    "pip_next": ("/api/pip/next", None),
    "volume_up": ("/api/volume", {"delta": 5}),
    "volume_down": ("/api/volume", {"delta": -5}),
    "mute": ("/api/volume", {"mute": "toggle"}),
}


def load_keymap():
    cfg = yaml.safe_load((REPO / "config/keys.yaml").read_text()) or {}
    keymap = {}
    for action, keys in cfg.items():
        if action not in ACTIONS:
            print("άγνωστη ενέργεια στο keys.yaml:", action, flush=True)
            continue
        for k in keys or []:
            code = ecodes.ecodes.get(k)
            if code is None:
                print("άγνωστο πλήκτρο:", k, flush=True)
            else:
                keymap[code] = action
    return keymap


def call(action):
    path, body = ACTIONS[action]
    data = json.dumps(body or {}).encode()
    req = urllib.request.Request(BACKEND + path, data=data, method="POST",
                                 headers={"Content-Type": "application/json"})
    try:
        urllib.request.urlopen(req, timeout=10).read()
    except OSError as e:
        print("backend:", e, flush=True)


async def watch(dev, keymap, watched):
    print("παρακολουθώ:", dev.path, dev.name, flush=True)
    try:
        async for ev in dev.async_read_loop():
            # value 1 = πάτημα, 2 = autorepeat (μόνο για ένταση)
            if ev.type != ecodes.EV_KEY or ev.code not in keymap:
                continue
            action = keymap[ev.code]
            if ev.value == 1 or (ev.value == 2 and action.startswith("volume")):
                await asyncio.to_thread(call, action)
    except OSError:
        print("αποσυνδέθηκε:", dev.path, flush=True)
    finally:
        watched.discard(dev.path)


async def main():
    keymap = load_keymap()
    watched = set()
    while True:
        for path in evdev.list_devices():
            if path in watched:
                continue
            try:
                dev = evdev.InputDevice(path)
                keys = dev.capabilities().get(ecodes.EV_KEY, [])
            except OSError:
                continue
            if any(code in keymap for code in keys):
                watched.add(path)
                asyncio.create_task(watch(dev, keymap, watched))
        await asyncio.sleep(3)


if __name__ == "__main__":
    asyncio.run(main())
