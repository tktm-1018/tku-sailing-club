"""サイト内で使う文字だけを抜き出した日本語フォントを作る。文章を変えたら実行し直す。"""
import pathlib, subprocess, sys
R = pathlib.Path(__file__).resolve().parents[1]
text = ''.join(p.read_text() for p in [*R.glob('*.html'), *R.glob('src/**/*.ts*')])
kana = ''.join(chr(c) for c in range(0x3041, 0x30FF))
chars = ''.join(sorted(set(text + kana + '年月日曜土学部員、。「」『』（）！？〜・ー々'))).replace('\n', '')
(R / 'public/fonts').mkdir(parents=True, exist_ok=True)
F = R / 'node_modules/@fontsource'
jobs = [('zen-kaku-gothic-new', w) for w in (500, 700, 900)] + [('yusei-magic', 400)]
for fam, w in jobs:
    out = R / f'public/fonts/{fam}-{w}.woff2'
    subprocess.run([sys.executable, '-m', 'fontTools.subset', str(F / fam / 'files' / f'{fam}-japanese-{w}-normal.woff2'),
        f'--text={chars}', '--flavor=woff2', '--layout-features=*', f'--output-file={out}'], check=True)
    print(out.name, out.stat().st_size // 1024, 'KB')
for fam in ('zen-kaku-gothic-new', 'yusei-magic', 'big-shoulders-display', 'schibsted-grotesk', 'space-mono'):
    (R / f'public/fonts/LICENSE-{fam}.txt').write_bytes((F / fam / 'LICENSE').read_bytes())
for fam, w in [('big-shoulders-display', 800), ('big-shoulders-display', 900), ('schibsted-grotesk', 500), ('schibsted-grotesk', 800), ('space-mono', 400), ('space-mono', 700)]:
    n = f'{fam}-latin-{w}'
    (R / f'public/fonts/{n}.woff2').write_bytes((F / fam / 'files' / f'{n}-normal.woff2').read_bytes())
