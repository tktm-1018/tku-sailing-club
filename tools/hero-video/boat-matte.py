"""python3 boat-matte.py <prefix> <out.png|out.webp> [scale] [pad]

Makes one transparent picture of the boat from boat-layer.js's pair <prefix>_k.png (on black) and <prefix>_w.png (on white):
alpha = 1 - (white - black), colour = black / alpha. The result is cropped to the boat (plus pad pixels) and scaled.
Prints where the crop sits in the frame, as percentages for the CSS (left, top, width of the 16:9 film box).
"""
import sys
import numpy as np
from PIL import Image

prefix, out = sys.argv[1], sys.argv[2]
scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
pad = int(sys.argv[4]) if len(sys.argv) > 4 else 12

k = np.asarray(Image.open(prefix + '_k.png').convert('RGB')).astype(np.float32)
w = np.asarray(Image.open(prefix + '_w.png').convert('RGB')).astype(np.float32)
H, W = k.shape[:2]
a = np.clip(1.0 - (w - k).mean(axis=2) / 255.0, 0.0, 1.0)
a[a < 0.012] = 0.0                      # screenshot noise far from the boat
ys, xs = np.where(a > 0)
x0, x1 = max(xs.min() - pad, 0), min(xs.max() + 1 + pad, W)
y0, y1 = max(ys.min() - pad, 0), min(ys.max() + 1 + pad, H)
al = a[y0:y1, x0:x1, None]
rgb = np.clip(np.where(al > 0, k[y0:y1, x0:x1] / np.maximum(al, 1e-4), 0), 0, 255)
# premultiplied resize keeps the edge colours clean
pm = np.concatenate([rgb * al, al * 255.0], axis=2)
im = Image.fromarray(pm.astype(np.uint8), 'RGBa')
if scale != 1.0:
    im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
im = im.convert('RGBA')
if out.endswith('.webp'):
    im.save(out, lossless=True, method=6)
else:
    im.save(out)
print('size', im.size, 'frame', (W, H))
print('css left %.3f%% top %.3f%% width %.3f%% (aspect %d / %d)' % (100 * x0 / W, 100 * y0 / H, 100 * (x1 - x0) / W, x1 - x0, y1 - y0))
