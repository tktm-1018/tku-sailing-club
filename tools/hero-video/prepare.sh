#!/bin/bash
# prepare.sh <video from Canva.mp4> [crossfade seconds, default 0.8] [crf, default 24]
# Makes the files the top page plays in its video mode (redesign.html?hero=video):
#   media/hero-video/great-wave.mp4  silent, H.264 (yuv420p, fast start), its last seconds dissolved into its first frames so the loop has no seam
#   media/hero-video/great-wave.jpg  the loop's first frame (shown before the video starts, and instead of it with "reduce motion")
# The loop is the source from <crossfade> seconds on; its end fades into the source's first <crossfade> seconds, so it is that much shorter.
set -e
IN="$1"; X="${2:-0.8}"; CRF="${3:-24}"
R="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$R/media/hero-video"
[ -f "$IN" ] || { echo "usage: prepare.sh <video.mp4> [crossfade] [crf]"; exit 1; }
mkdir -p "$OUT"
D=$(ffprobe -v error -select_streams v:0 -show_entries format=duration -of csv=p=0 "$IN")
OFF=$(python3 -c "print(round($D - 2 * $X, 3))")
ffmpeg -hide_banner -loglevel error -y -i "$IN" -filter_complex "
  [0:v]split[a][b];
  [a]trim=start=$X,setpts=PTS-STARTPTS[main];
  [b]trim=end=$X,setpts=PTS-STARTPTS[head];
  [main][head]xfade=transition=fade:duration=$X:offset=$OFF,scale=1280:720:flags=lanczos,format=yuv420p[v]" \
  -map "[v]" -an -c:v libx264 -preset slow -tune animation -crf "$CRF" -profile:v high -level 4.0 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart "$OUT/great-wave.mp4"
ffmpeg -hide_banner -loglevel error -y -i "$OUT/great-wave.mp4" -frames:v 1 -q:v 3 "$OUT/great-wave.jpg"
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration,size -of default=nw=1 "$OUT/great-wave.mp4"
ls -la "$OUT"
