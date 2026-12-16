# Compare the canonical-view render with the flat print.
#   python3 compare.py render.png            one screen pixel per print pixel
#   python3 compare.py render.png 4          4x4 samples per print pixel, tiles render_i_j.png
import numpy as np, sys, collections
from PIL import Image
from classify import PAL
OUT='/home/claude/scratch/wave3d/'
K=np.load(OUT+'K.npy'); S=np.load(OUT+'A.npy'); h,w=K.shape
path=sys.argv[1] if len(sys.argv)>1 else '/tmp/wv_exact.png'; N=int(sys.argv[2]) if len(sys.argv)>2 else 1
pal=np.vstack([PAL,[[255,0,255]]]).astype(np.int32)
BASE=1200            # the model stands on the base line y = 1200; below it nothing is drawn
exp=np.where(S&(np.arange(h)[:,None]<BASE),K,5)
L=[]
tot=0; nbad=0; ninexact=0; pairs=collections.Counter(); cells=collections.Counter(); maxerr=0.0; badpx=np.zeros((h,w),bool)
for j in range(N):
    for i in range(N):
        im=np.array(Image.open(path if N==1 else path.replace('.png','_%d_%d.png'%(i,j))).convert('RGB')).astype(np.int32)
        assert im.shape[:2]==(h,w),im.shape
        d=((im[:,:,None,:]-pal[None,None,:,:])**2).sum(-1); got=d.argmin(-1); err=np.sqrt(d.min(-1))
        # print pixel seen by each screen pixel of this tile
        yy=(j*h+np.arange(h))//N; xx=(i*w+np.arange(w))//N
        e=exp[np.ix_(yy,xx)]
        rows=np.ones((h,w),bool)
        bad=(got!=e)&rows
        tot+=int(rows.sum()); nbad+=int(bad.sum()); ninexact+=int(((err>1.5)&rows).sum()); maxerr=max(maxerr,float(err[rows].max()))
        if bad.any():
            ys,xs=np.where(bad)
            pairs.update(zip(e[bad].tolist(),got[bad].tolist()))
            cells.update(zip((xx[xs]//100*100).tolist(),(yy[ys]//100*100).tolist()))
            badpx[yy[ys],xx[xs]]=True
            for y_,x_ in list(zip(ys,xs))[:20000]: L.append((int(i*w+x_),int(j*h+y_),int(e[y_,x_]),int(got[y_,x_]),*im[y_,x_].tolist()))
        if N==1:
            vis=im.astype(np.uint8).copy(); vis[bad]=(255,0,0); Image.fromarray(vis).save('/tmp/wv_diff.png')
print('samples compared',tot,'| different',nbad,'| not an exact print colour',ninexact,'| max colour distance',round(maxerr,2))
if nbad:
    print('expected->got',dict(pairs)); print('where (100px cells):',cells.most_common(12))
    print('print pixels affected',int(badpx.sum()))
np.save('/tmp/wv_badpx.npy',badpx); np.save('/tmp/wv_badlist.npy',np.array(L,dtype=np.int32).reshape(-1,7))
