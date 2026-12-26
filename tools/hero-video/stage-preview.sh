#!/bin/bash
# stage-preview.sh <output folder> : the top page in its video mode as a self-contained folder (index.html + the files it loads, no 3D files),
# for publishing as a preview page. The folder is emptied first.
set -e
D="$1"; R="$(cd "$(dirname "$0")/../.." && pwd)"
[ -n "$D" ] || { echo "usage: stage-preview.sh <output folder>"; exit 1; }
rm -rf "$D"; mkdir -p "$D/js" "$D/media/hero-video"
python3 - "$R/redesign.html" "$D/index.html" <<'PY'
import sys
src, dst = sys.argv[1:]
s = open(src, encoding='utf-8').read()
def swap(old, new):
    global s
    assert s.count(old) == 1, old
    s = s.replace(old, new)
swap('<html lang="ja">', '<html lang="ja" class="hero-video">')
swap('  <title>東京経済大学 体育会ヨット部</title>\n',
     '  <title>ヨット部サイト 動画背景の試作</title>\n'
     '  <meta name="claude:search" content="大学ヨット部の公式サイトのリデザイン案で、トップ画面の背景を3Dの代わりに動画にした試作。浮世絵の版画のような大波が、絵柄のまま生きもののように動き、溜めてから一振りして水の帯を放つ短い動画が、音なしで繰り返し流れる。その上に見出しと申し込みボタン、手前に470級ヨットの絵が重なる。縦に読み進めるページで、動きを減らす設定では止め絵になる。">\n')
# the 3D bundle is not used in this mode: do not preload it; preload the still instead
swap('  <link rel="modulepreload" href="js/hero3d.min.js">\n', '  <link rel="preload" as="image" href="media/hero-video/great-wave.jpg">\n')
open(dst, 'w', encoding='utf-8').write(s)
PY
cp "$R/js/motion.min.js" "$D/js/"
cp "$R"/media/IMG_*.jpg "$D/media/"
cp "$R/media/hero-video/great-wave.mp4" "$R/media/hero-video/great-wave.jpg" "$R/media/hero-video/boat.webp" "$D/media/hero-video/"
find "$D" -type f | wc -l; du -sh "$D"
