# upscale.py <video.mp4> <model.onnx> <out folder> [out height, default 1080]
# Redraws each frame of the AI video larger and sharper (Real-ESRGAN "anime video v3", run on the CPU with onnxruntime),
# so the print's ink lines stay crisp when the video fills a large screen. Writes f_0000.png, f_0001.png, … (one per source frame).
#   model.onnx comes from sr-convert.py (see its header for where the weights are published).
# The video moves "on twos" (each picture is held for two frames), so frames that show the same picture are averaged
# (which also removes some compression noise) and redrawn once.
# The redrawing makes flat areas a little brighter (about +4 of 255 on the paper white here), so the first picture is used to
# measure that shift per colour channel (redrawn = gain x source + add, over the flat areas), and it is taken out of every picture.
# Needs: ffmpeg, numpy, opencv-python, onnxruntime.   About 5 s per picture on 4 CPU cores for a 1280x720 source.
import os
import subprocess
import sys
import time

import cv2
import numpy as np
import onnxruntime as ort

src, model, out = sys.argv[1], sys.argv[2], sys.argv[3]
out_h = int(sys.argv[4]) if len(sys.argv) > 4 else 1080
os.makedirs(out, exist_ok=True)

probe = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', src],
                       capture_output=True, text=True, check=True).stdout.strip().split(',')
w, h = int(probe[0]), int(probe[1])
# decode as the browser does: an HD file without colour tags is read as BT.709, limited range
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc:flags=bicubic+accurate_rnd+full_chroma_int',
                      '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
frames = np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)
n = len(frames)

# which frames repeat the picture before them: the change from one frame to the next, measured on a small copy
small = np.stack([cv2.resize(f, (320, 180), interpolation=cv2.INTER_AREA) for f in frames]).astype(np.int16)
step = np.array([0.0] + [float(np.abs(small[i] - small[i - 1]).mean()) for i in range(1, n)])
odd, even = step[1::2], step[2::2]
held = None  # parity of the frame index at which the picture does NOT change, when the video is on twos
if len(odd) > 8 and len(even) > 8:
    if np.median(even) * 3 < np.median(odd):
        held = 0
    elif np.median(odd) * 3 < np.median(even):
        held = 1
groups = [[0]]
for i in range(1, n):
    same = step[i] < 0.45 or (held is not None and i % 2 == held)
    if same:
        groups[-1].append(i)
    else:
        groups.append([i])
print('%d frames, %dx%d, %d different pictures%s' % (n, w, h, len(groups), ' (on twos)' if held is not None else ''), flush=True)

opt = ort.SessionOptions()
opt.intra_op_num_threads = os.cpu_count() or 4
net = ort.InferenceSession(model, opt, providers=['CPUExecutionProvider'])
out_w = int(round(out_h * w / h / 2)) * 2


def redraw(g):  # the frames of one picture, averaged, redrawn 4x larger: floats 0..1
    x = frames[g].astype(np.float32).mean(0) / 255.0
    return x, net.run(None, {'x': np.ascontiguousarray(x.transpose(2, 0, 1)[None])})[0][0].transpose(1, 2, 0)


def colour_shift(x, y):  # per channel (gain, add) with redrawn = gain * source + add, measured where the source is flat
    xs = cv2.GaussianBlur(x, (0, 0), 2.0)
    ys = cv2.GaussianBlur(cv2.resize(np.clip(y, 0, 1), (w, h), interpolation=cv2.INTER_AREA), (0, 0), 2.0)
    grad = np.abs(np.diff(xs, axis=0, prepend=xs[:1])).sum(-1) + np.abs(np.diff(xs, axis=1, prepend=xs[:, :1])).sum(-1)
    flat = cv2.dilate(grad, np.ones((15, 15), np.uint8)) < 6 / 255
    return [np.polyfit(xs[flat][:, c], ys[flat][:, c], 1) for c in range(3)]


shift = colour_shift(*redraw(groups[0]))
gain = np.array([s[0] for s in shift], np.float32)
add = np.array([s[1] for s in shift], np.float32)
print('colour shift of the redrawing (gain, add on 0..255): ' + '  '.join('%.4f, %+.2f' % (g_, a_ * 255) for g_, a_ in zip(gain, add)), flush=True)
t0 = time.time()
for gi, g in enumerate(groups):
    first = os.path.join(out, 'f_%04d.png' % g[0])
    if not os.path.exists(first):
        y = (redraw(g)[1] - add) / gain
        y = cv2.resize(np.clip(y, 0, 1), (out_w, out_h), interpolation=cv2.INTER_AREA)
        tmp = first + '.tmp.png'
        cv2.imwrite(tmp, cv2.cvtColor((y * 255 + 0.5).astype(np.uint8), cv2.COLOR_RGB2BGR), [cv2.IMWRITE_PNG_COMPRESSION, 3])
        os.replace(tmp, first)
    for i in g[1:]:
        p = os.path.join(out, 'f_%04d.png' % i)
        if not os.path.exists(p):
            os.link(first, p)
    if gi % 10 == 0 or gi == len(groups) - 1:
        print('picture %d/%d  (frames %d-%d)  %.0fs' % (gi + 1, len(groups), g[0], g[-1], time.time() - t0), flush=True)
print('done: %d frames at %dx%d in %s' % (n, out_w, out_h, out), flush=True)
