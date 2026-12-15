import sys, numpy as np, cv2
from PIL import Image
src = np.array(Image.open(sys.argv[1]).convert('RGB'))
x0,y0,x1,y1 = map(int, sys.argv[2:6])
im = src[y0:y1, x0:x1]
lab = cv2.cvtColor(im, cv2.COLOR_RGB2LAB).astype(np.float32)
C = {'line':'#1a2436','navy':'#23405f','mid':'#2f658b','pale':'#a3bec2','cream':'#f4f2e0','paper':'#efddb8','gray':'#8a8a86','wood':'#d6b48a'}
names=list(C)
def tolab(h):
    r=np.uint8([[[int(h[1:3],16),int(h[3:5],16),int(h[5:7],16)]]]); return cv2.cvtColor(r,cv2.COLOR_RGB2LAB)[0,0].astype(np.float32)
cent=np.stack([tolab(C[n]) for n in names])
# light k-means refinement
X=lab.reshape(-1,3)
for it in range(6):
    d=((X[:,None,:]-cent[None])**2).sum(-1); k=d.argmin(1)
    for i in range(len(names)):
        m=k==i
        if m.sum()>50: cent[i]=0.5*cent[i]+0.5*X[m].mean(0)
lbl=k.reshape(im.shape[:2])
np.save(sys.argv[6]+'_lbl.npy', lbl)
rgb=cv2.cvtColor(cent[None].astype(np.uint8),cv2.COLOR_LAB2RGB)[0]
for n,c in zip(names,rgb): print(n,'#%02x%02x%02x'%tuple(c),(lbl==names.index(n)).mean().round(3))
vis=rgb[lbl]
Image.fromarray(vis).save(sys.argv[6]+'_seg.png')
