# Extended flat texture for the 3D wave: whole wave to a rounded left shoulder, flat base, boat stern removed.
# canvas T: T.x = 2*crop.x + 8, T.y = 2*crop.y - 34, size 2304 x 1208
# (= pixel of the former flat picture media/ukiyoe/gw.png + (260, 8); that picture was removed after commit 7e69bc5)
import numpy as np, cv2, json
from PIL import Image
from scipy import ndimage as ndi
from classify import classify, PAL, SRC
OUT='/home/claude/scratch/wave3d/'
import os; os.makedirs(OUT,exist_ok=True)
k,im,lbl=classify(); H,W=k.shape
wave=np.load(SRC+'wave_mask.npy')
BASE=617                      # crop row of the flat base
yy,xx=np.mgrid[0:H,0:W]
# ---- top outline for the far left (below the signature)
bar=np.isin(k,[0,1,2])
cc,n=ndi.label(bar); sz=ndi.sum(bar,cc,range(1,n+1)); bar=np.isin(cc,1+np.where(sz>=25)[0])
top=np.full(W,H)
for x in range(0,420):
    ys=np.where(bar[335:,x])[0]
    if len(ys): top[x]=335+ys.min()
old=np.array([np.where(wave[:,x])[0].min() if wave[:,x].any() else H for x in range(W)])
top[126:]=np.minimum(top[126:],old[126:]) ; top[420:]=old[420:]
top[:420]=ndi.maximum_filter1d(ndi.minimum_filter1d(top[:420],7),5)
# ---- rounded left shoulder (elliptic quadrant) starting at the lowest point of the outline
xs0=int(np.argmax(top[60:130])+60); ys0=int(top[xs0]); AX,BY=xs0-8, 168
gam=np.full(W,0.0)
for x in range(0,xs0):
    t=(xs0-x)/AX
    gam[x]= ys0+BY*(1-np.sqrt(max(0,1-t*t))) if t<1 else H
print('shoulder start',xs0,ys0)
topN=np.maximum(top,gam)
left=(xx<420)&(yy>=topN[None,:])&(yy<=BASE+4)&(xx>=8)
A2=(wave&(yy<=BASE))|left
# rows just below the base: repeat the base row (texture margin only; geometry stops at the base)
k=k.copy()
for y in range(BASE-2,BASE+5):
    A2[y,420:]=A2[BASE-3,420:]
    k[y,420:]=k[BASE-3,420:]
# ---- remove the boat's stern (wood + its outlines) and refill from the neighbouring water/foam
poly=np.array([(52,512),(68,512),(142,626),(70,626)],np.int32)
rm=np.zeros((H,W),np.uint8); cv2.fillPoly(rm,[poly],1); rm=rm.astype(bool)
wood=np.isin(lbl,[5,7])&(yy>505)&(xx<160)&(xx>40)
cc,n=ndi.label(wood); sz=ndi.sum(wood,cc,range(1,n+1)); wood=np.isin(cc,1+np.where(sz>=150)[0])
rm|=ndi.binary_dilation(wood,iterations=3)
src_bad=rm|(k==0)
idx=ndi.distance_transform_edt(src_bad,return_distances=False,return_indices=True)
kf=k.copy(); kf[src_bad]=k[idx[0],idx[1]][src_bad]
# soften the straight Voronoi edges of the refill into rounded patches (only inside the removed area)
ohf=np.stack([cv2.GaussianBlur((kf==i).astype(np.float32),(0,0),5.0) for i in (1,2,3,4)])
k[rm]=(np.argmax(ohf,0)+1)[rm]
np.save(OUT+'A2_crop.npy',A2); np.save(OUT+'k_crop.npy',k)
# ---- 2x upscale exactly like the first texture
X0,Y0,X1,Y1=-4,17,1148,621
kp=np.full((Y1-Y0,X1-X0),4,np.uint8); ap=np.zeros((Y1-Y0,X1-X0),np.float32)
kp[:,4:]=k[Y0:Y1,0:X1]; ap[:,4:]=A2[Y0:Y1,0:X1]
SC=2
oh=[cv2.resize((kp==i).astype(np.float32),None,fx=SC,fy=SC,interpolation=cv2.INTER_CUBIC) for i in range(5)]
oh=[cv2.GaussianBlur(o,(0,0),1.1) for o in oh]; oh[0]*=1.35
K=np.argmax(np.stack(oh),0).astype(np.uint8)
A=cv2.GaussianBlur(cv2.resize(ap,None,fx=SC,fy=SC,interpolation=cv2.INTER_CUBIC),(0,0),1.0)>0.5
h,w=K.shape; print('canvas',w,h)
# continuous ink outline along the back slope and round the new shoulder
tx=np.arange(w)
for xc in range(w):
    cx=(xc-8)/2
    if cx>746: break
    ys=np.where(A[:,xc])[0]
    if len(ys): K[ys[0]:ys[0]+4,xc]=0
dist=ndi.distance_transform_edt(A)
ty,tx2=np.mgrid[0:h,0:w]
sh=(tx2<2*xs0+8)&A&(dist<4.5)&(ty<2*BASE-34-2)
K[sh]=0
np.save(OUT+'K.npy',K); np.save(OUT+'A.npy',A)
P=np.where(A,K,5).astype(np.uint8)
pi=Image.fromarray(P,'P'); pp=list(PAL.flatten())+[0,0,0]; pi.putpalette(pp+[0]*(768-len(pp)))
pi.save(OUT+'wave.png',optimize=True,transparency=bytes([255]*5+[0]))
json.dump({'size':[w,h],'base':2*BASE-34,'shoulder':[xs0,ys0,AX,BY]},open(OUT+'tex.json','w'))
full=np.zeros((h,w,3),np.uint8); full[:]=(200,120,120); full[A]=PAL[K][A]
Image.fromarray(full).save(OUT+'flat.png')
Image.fromarray(full[560:1208,0:900]).save('/tmp/t_left.png')
Image.fromarray(full).resize((w//2,h//2),Image.LANCZOS).save('/tmp/t_all.png')
print('alpha px',int(A.sum()), os.path.getsize(OUT+'wave.png'))
