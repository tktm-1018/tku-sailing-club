"""写真を新デザイン用に書き出す。青い海を土台デザインの緑に寄せ、WebP にする。
使い方: python3 scripts/make_images.py [Driveの写真フォルダ]
"""
import sys, pathlib
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'renewal/public/img'
DRIVE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/drive-photos/')

# 青〜水色だけを青緑へ回す。肌、赤いセール番号、黄色いライフジャケットは変えない。
def hue(h):
    if 125 <= h <= 180:
        return int(h - 21 * min(1, (h - 125) / 14))
    return h

def grade(im):
    h, s, v = im.convert('HSV').split()
    blue = h.point(lambda x: 255 if 125 <= x <= 180 else 0)
    s2 = s.point(lambda x: int(min(x * .86, 105 + x * .2)))
    s = Image.composite(s2, s, blue)
    return Image.merge('HSV', (h.point(hue), s, v)).convert('RGB')

def save(src, name, width, q=78):
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    grade(im).save(OUT / f'{name}.webp', quality=q, method=6)

OUT.mkdir(parents=True, exist_ok=True)
for f in sorted((ROOT / 'media').glob('IMG_*.jpg')):
    n = f.stem.split('_')[1]
    save(f, n, 1280)
    save(f, f'{n}-s', 480, 72)
if DRIVE.exists():
    for n in ('2336', '2342', '2344', '2357'):
        save(DRIVE / f'IMG_{n}.jpg', n, 2400 if n in ('2336', '2344') else 1400, 76)
