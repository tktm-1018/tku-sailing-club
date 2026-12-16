# after print-same.js: count differing pixels a vs b (committed vs working tree, print look) and b vs d (print before / after a visit to the live look)
import sys, numpy as np
from PIL import Image
d = sys.argv[1] if len(sys.argv) > 1 else '/tmp/psame'
def load(n): return np.array(Image.open('%s/%s.png' % (d, n)).convert('RGB')).astype(int)
import os
for x, y in (('a', 'b'), ('b', 'd'), ('b', 'c')):
    if not os.path.exists('%s/%s.png' % (d, y)): continue
    A, B = load(x), load(y)
    df = np.abs(A - B).sum(-1); n = int((df > 0).sum())
    print('%s vs %s: differing pixels %d of %d%s' % (x, y, n, df.size, '  (max difference %d, more than 8: %d)' % (int(df.max()), int((df > 8).sum())) if n else ''))
    if n and (x, y) != ('b', 'c'):
        Image.fromarray(np.where((df > 0)[..., None], np.array([255, 0, 0]), A // 2 + 96).astype(np.uint8)).save('%s/diff_%s%s.png' % (d, x, y))
