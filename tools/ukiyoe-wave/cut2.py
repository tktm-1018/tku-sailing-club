import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
lbl=np.load('lbl2.npy'); H,W=lbl.shape
s=1.3333; D=lambda v:int(v*s)
bar=np.isin(lbl,[0,1,2])            # line/navy/mid
cc,n=ndi.label(bar); sz=ndi.sum(bar,cc,range(1,n+1))
bar=np.isin(cc,1+np.where(sz>=25)[0])
# cartouche/signature out
for (a,b,c,d) in [(68,0,138,212),(15,80,78,305)]: bar[D(b):D(d),D(a):D(c)]=False
yy,xx=np.mgrid[0:H,0:W]
top=np.full(W,H); 
for x in range(D(95),min(W,D(905))):
    ys=np.where(bar[:,x])[0]
    if len(ys): top[x]=ys.min()
top=ndi.minimum_filter1d(top,11); top=ndi.maximum_filter1d(top,5)
A=(yy>=top[None,:])&(xx>=D(95))
# right boundary per row: tower uses navy/mid, crest uses all barrier
blue=np.isin(lbl,[1,2]);
right=np.zeros(H,int)
for y in range(H):
    xs=np.where(bar[y])[0]
    if len(xs): right[y]=xs.max()
right=ndi.maximum_filter1d(right,5)
B=xx<=right[:,None]+2
wave=A&B
# pockets: in crest zone, sky = far from any barrier
dist=ndi.distance_transform_edt(~(bar|np.isin(lbl,[3])))
zone=(yy<D(470))&(xx>D(560))
far=(zone&(dist>8))|(~wave)
cc,n=ndi.label(far)
ext=set(np.unique(cc[~wave]))-{0}
far=np.isin(cc,list(ext))&zone&(dist>8)
wave&=~far
# bottom cut
poly=np.array([[D(x),D(y)] for x,y in [(0,345),(300,545),(380,505),(470,463),(905,463),(905,690),(0,690)]],np.int32)
cut=np.zeros((H,W),np.uint8);cv2.fillPoly(cut,[poly],1); wave&=cut==0
for (a,b,c,d) in [(68,0,138,212),(15,80,78,305)]: wave[D(b):D(d),D(a):D(c)]=False
wave=ndi.binary_opening(wave,iterations=1)
cc,n=ndi.label(wave); sz=ndi.sum(wave,cc,range(1,n+1)); wave=np.isin(cc,1+np.where(sz>=200)[0])
np.save('wave_mask.npy',wave)
vis=np.array(Image.open('crop0.png').convert('RGB'));vis[~wave]=(255,0,255)
Image.fromarray(vis).resize((900,682)).save('/tmp/mask.jpg')
