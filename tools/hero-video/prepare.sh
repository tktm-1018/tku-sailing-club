#!/bin/bash
# prepare.sh <video.mp4 | folder of frames f_0000.png, f_0001.png, …>
# Makes the files the top page plays in its video mode (redesign.html?hero=video):
#   media/hero-video/great-wave.mp4  silent, H.264 (yuv420p, BT.709, fast start), cut and dissolved so that the loop has no seam
#   media/hero-video/great-wave.jpg  the loop's first frame (shown before the video starts, and instead of it with "reduce motion")
# A folder of frames is what upscale.py writes (the source redrawn larger); a video file is used as it is.
# Settings (environment variables), counted in source frames:
#   START  first frame of the stretch that is used (default 0)
#   END    one past its last frame (default: the whole source)
#   FADE   how many frames at the end are dissolved into the frames from START on (default 19).
#          The loop is START+FADE … END-FADE as it is, then FADE dissolved frames, so it is END-START-FADE frames long.
#          On a video that moves "on twos", keep START odd and FADE even so the held pairs stay together.
#   HEIGHT output height (default 720), CRF x264 quality (default 24), FPS frame rate of a folder of frames (default 24)
# The file in the repository was made from the Canva video (1280x720, 241 frames, moving on twos) like this:
#   python3 tools/hero-video/sr-convert.py realesr-animevideov3.pth animevideov3-x4.onnx
#   python3 tools/hero-video/upscale.py "Great Wave hero loop.mp4" animevideov3-x4.onnx frames 1080
#   START=1 END=239 FADE=4 HEIGHT=1080 CRF=24 bash tools/hero-video/prepare.sh frames
# (the last frames of that video already begin the next swell, so the loop is closed where they match the first frames best)
set -e
IN="$1"
R="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$R/media/hero-video"
{ [ -f "$IN" ] || [ -d "$IN" ]; } || { echo "usage: [START=..] [END=..] [FADE=..] [HEIGHT=..] [CRF=..] prepare.sh <video.mp4 | folder of frames>"; exit 1; }
mkdir -p "$OUT"
FPS="${FPS:-24}"; CRF="${CRF:-24}"; H="${HEIGHT:-720}"; S="${START:-0}"; F="${FADE:-19}"
if [ -d "$IN" ]; then
  SRC=(-framerate "$FPS" -i "$IN/f_%04d.png"); N=$(ls "$IN" | grep -c '^f_[0-9]*\.png$')
else
  SRC=(-i "$IN"); N=$(ffprobe -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets -of csv=p=0 "$IN")
  FPS=$(ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of csv=p=0 "$IN")
fi
E="${END:-$N}"
read -r DUR OFF LEN <<<"$(python3 -c "
from fractions import Fraction as Q
fps=Q('$FPS'); s,e,f=$S,$E,$F
assert 0<=s and e<=$N and e-s>2*f>0, 'START/END/FADE do not fit the source'
print(float(f/fps), float((e-s-2*f)/fps), e-s-f)")"
# an HD source without colour tags is read as BT.709 (limited range), as browsers do; the work is done in RGB
ffmpeg -hide_banner -loglevel error -y "${SRC[@]}" -filter_complex "
  [0:v]scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int,format=gbrp,split[a][b];
  [a]trim=start_frame=$((S + F)):end_frame=$E,setpts=PTS-STARTPTS[main];
  [b]trim=start_frame=$S:end_frame=$((S + F)),setpts=PTS-STARTPTS[head];
  [main][head]xfade=transition=fade:duration=$DUR:offset=$OFF,scale=-2:$H:flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709:out_range=tv,format=yuv420p[v]" \
  -map "[v]" -an -c:v libx264 -preset slow -tune animation -crf "$CRF" -profile:v high -level 4.0 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -movflags +faststart "$OUT/great-wave.mp4"
# the still: through RGB, so that the JPEG (BT.601, full range) shows the same colours as the video's first frame
ffmpeg -hide_banner -loglevel error -y -i "$OUT/great-wave.mp4" -frames:v 1 \
  -vf "scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int,format=rgb24" -q:v 3 "$OUT/great-wave.jpg"
echo "loop: $LEN frames (source frames $((S + F))-$((E - F - 1)), then $F dissolved)"
ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,profile,level,width,height,r_frame_rate,nb_frames,color_space:format=duration,size -of default=nw=1 "$OUT/great-wave.mp4"
ls -la "$OUT"
