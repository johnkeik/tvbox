#!/usr/bin/env bash
# Spotify (επίσημος client). Μένει ανοιχτός κρυφός (apps.yaml: background) ώστε να
# φαίνεται ως συσκευή «TV Σαλόνι» στο Spotify του κινητού.
exec spotify --force-device-scale-factor=1.5 "$@"
