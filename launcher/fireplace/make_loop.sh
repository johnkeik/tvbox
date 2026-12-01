#!/usr/bin/env bash
# Κάνει ένα κομμάτι βίντεο (τζάκι) loop χωρίς ορατή ένωση:
#   make_loop.sh <src.mp4> <out.mp4> [crossfade δευτ.]
# Το τέλος σβήνει σιγά μέσα στην αρχή (xfade/acrossfade), οπότε το τελευταίο
# καρέ της εξόδου είναι ίδιο με το πρώτο. 1080p30 H.264: ο Chrome το αποκωδικοποιεί
# στον επεξεργαστή, και τα 30 fps είναι αρκετά για φωτιά (μισό κόστος από τα 60).
set -euo pipefail
src=$1 out=$2 x=${3:-3}
len=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$src")
off=$(python3 -c "print(round($len - 2 * $x, 3))")
# Το αρχείο διαβάζεται δύο φορές (όχι split: το ffmpeg κολλούσε περιμένοντας).
# Το fps μπαίνει μετά το trim: το xfade θέλει σταθερό ρυθμό καρέ.
ffmpeg -hide_banner -loglevel error -stats -y -i "$src" -t "$x" -i "$src" -filter_complex "
  [0:v]trim=start=$x,setpts=PTS-STARTPTS,fps=30,scale=1920:1080,setsar=1[va];
  [1:v]setpts=PTS-STARTPTS,fps=30,scale=1920:1080,setsar=1[vb];
  [va][vb]xfade=transition=fade:duration=$x:offset=$off,format=yuv420p[v];
  [0:a]atrim=start=$x,asetpts=PTS-STARTPTS[aa];
  [1:a]asetpts=PTS-STARTPTS[ab];
  [aa][ab]acrossfade=d=$x[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset veryfast -crf 22 -profile:v high -g 60 \
  -c:a aac -b:a 128k -movflags +faststart "$out.tmp.mp4"
mv "$out.tmp.mp4" "$out"
