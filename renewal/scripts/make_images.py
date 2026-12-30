"""写真を新デザイン用に書き出す。青の配色に合わせ、WebP にする。
使い方: python3 scripts/make_images.py [Driveの写真フォルダ]
"""
import sys, pathlib
from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'renewal/public/img'
DRIVE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/drive-photos/')

# 緑がかった海と空だけを青へ寄せる（Drive の写真用）。もともと青い写真はそのまま使う。
def to_blue(im):
    h, s, v = im.convert('HSV').split()
    h = h.point(lambda x: int(x + (150 - x) * .75) if 75 <= x < 150 else x)
    return Image.merge('HSV', (h, s, v)).convert('RGB')

def save(src, name, width, q=78, blue=False):
    im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
    if im.width > width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    (to_blue(im) if blue else im).save(OUT / f'{name}.webp', quality=q, method=6)

OUT.mkdir(parents=True, exist_ok=True)
for f in sorted((ROOT / 'media').glob('IMG_*.jpg')):
    n = f.stem.split('_')[1]
    save(f, n, 1280)
    save(f, f'{n}-s', 480, 72)
if DRIVE.exists():
    for n in ('2336', '2342', '2344', '2357'):
        save(DRIVE / f'IMG_{n}.jpg', n, 2400 if n in ('2336', '2344') else 1400, 76, blue=True)
