#!/usr/bin/env python3
"""Εντολές στο mpv του Stremio μέσω JSON IPC (input-ipc-server στο mpv.conf).

  stremio-mpv.py get <ιδιότητα>...         π.χ. get audio-delay display-fps
  stremio-mpv.py set <ιδιότητα> <τιμή>     π.χ. set audio-delay 0.1
"""
import json, os, socket, sys

SOCK = os.path.join(os.environ.get("XDG_RUNTIME_DIR", "/run/user/1000"), "stremio", "mpv.sock")


def call(*cmd):
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(2)
        s.connect(SOCK)
        s.sendall((json.dumps({"command": list(cmd), "request_id": 1}) + "\n").encode())
        buf = b""
        while True:
            buf += s.recv(65536)
            for line in buf.split(b"\n"):
                if line.strip():
                    msg = json.loads(line)
                    if msg.get("request_id") == 1:
                        return msg


def main(argv):
    if len(argv) >= 2 and argv[0] == "get":
        for p in argv[1:]:
            r = call("get_property", p)
            print(f"{p} = {r.get('data')!r}" if r.get("error") == "success" else f"{p}: {r.get('error')}")
    elif len(argv) == 3 and argv[0] == "set":
        val = argv[2]
        try:
            val = json.loads(val)
        except ValueError:
            pass
        print(call("set_property", argv[1], val).get("error"))
    else:
        print(__doc__)
        return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
