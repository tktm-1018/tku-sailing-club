# Paint the water that is hidden behind the foam by continuing the print's stripes along their own direction
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
from classify import PAL
OUT='/home/claude/scratch/wave3d/'
K=np.load(OUT+'K.npy'); water=np.load(OUT+'water.npy'); wall=np.load(OUT+'wall.npy'); fold=np.load(OUT+'fold.npy')
h,w=K.shape; H2,W2=h//2,w//2
vis=water&wall
# visible stripes at half res (mid=1 / navy=0), ink and dots replaced by the nearest stripe colour
nl=vis&((K==1)|(K==2))
cc,n=ndi.label(vis); sz=ndi.sum(vis,cc,range(1,n+1)); bigc=np.isin(cc,1+np.where(sz>=16000)[0])
dfold=ndi.distance_transform_edt(~fold)
src=nl&bigc&(dfold>70)
idx=ndi.distance_transform_edt(~src,return_distances=False,return_indices=True)
mid=(K==2)[idx[0],idx[1]].astype(np.float32)
srcv=(vis&bigc&(dfold>70))
m2=cv2.resize(mid,(W2,H2),interpolation=cv2.INTER_AREA); v2=cv2.resize(srcv.astype(np.float32),(W2,H2),interpolation=cv2.INTER_AREA)>0.6
hid2=cv2.resize((wall&~vis).astype(np.uint8),(W2,H2),interpolation=cv2.INTER_NEAREST).astype(bool)
wall2=cv2.resize(wall.astype(np.uint8),(W2,H2),interpolation=cv2.INTER_NEAREST).astype(bool)
g=cv2.GaussianBlur(m2,(0,0),2.0)
gx=cv2.Sobel(g,cv2.CV_32F,1,0,ksize=3); gy=cv2.Sobel(g,cv2.CV_32F,0,1,ksize=3)
core=ndi.binary_erosion(v2,iterations=3).astype(np.float32)
def nconv(a,wt,s): return cv2.GaussianBlur(a*wt,(0,0),s), cv2.GaussianBlur(wt,(0,0),s)
J=[gx*gx,gx*gy,gy*gy]; Jf=[np.zeros_like(g) for _ in J]; Wf=np.zeros_like(g)
for s,wgt in ((10,1.0),(25,0.05),(60,0.002),(140,0.0001)):
    for i in range(3):
        a,b=nconv(J[i],core,s); Jf[i]+=wgt*a
    Wf+=wgt*nconv(J[0],core,s)[1]
Jf=[j/np.maximum(Wf,1e-12) for j in Jf]
th=0.5*np.arctan2(2*Jf[1],Jf[0]-Jf[2])+np.pi/2     # stripe direction
vx,vy=np.cos(th).astype(np.float32),np.sin(th).astype(np.float32)
ys,xs=np.where(hid2&wall2); N=len(ys)
best=np.zeros(N,np.float32); bestd=np.full(N,1e9,np.float32)
STEP=1.0
for sgn in (1,-1):
    px=xs.astype(np.float32).copy(); py=ys.astype(np.float32).copy()
    dx=sgn*vx[ys,xs]; dy=sgn*vy[ys,xs]
    alive=np.ones(N,bool); hit=np.zeros(N,bool); val=np.zeros(N,np.float32); dist=np.full(N,1e9,np.float32)
    for k in range(260):
        px[alive]+=STEP*dx[alive]; py[alive]+=STEP*dy[alive]
        ix=np.clip(np.rint(px).astype(int),0,W2-1); iy=np.clip(np.rint(py).astype(int),0,H2-1)
        out=(px<0)|(px>W2-1)|(py<0)|(py>H2-1)|~wall2[iy,ix]
        nh=alive&~out&v2[iy,ix]
        val[nh]=g[iy[nh],ix[nh]]; dist[nh]=k; hit|=nh
        alive&=~out&~nh
        ndx=vx[iy,ix]; ndy=vy[iy,ix]; flip=(ndx*dx+ndy*dy)<0
        ndx=np.where(flip,-ndx,ndx); ndy=np.where(flip,-ndy,ndy)
        dx=np.where(alive,ndx,dx); dy=np.where(alive,ndy,dy)
        if not alive.any(): break
    better=dist<bestd; best[better]=val[better]; bestd[better]=dist[better]
fill=np.zeros((H2,W2),np.float32); fill[ys,xs]=np.where(bestd<1e8,best,0.0)
# fade the stripes out far from where they were last seen
fade=np.zeros((H2,W2),np.float32); fade[ys,xs]=np.clip(1.25-bestd/200.0,0,1)
fill=cv2.GaussianBlur(fill*fade,(0,0),1.6)
full=cv2.GaussianBlur(cv2.resize(fill,(w,h),interpolation=cv2.INTER_CUBIC),(0,0),1.5)
hid=wall&~vis
KW=K.copy(); KW[hid]=np.where(full[hid]>0.5,2,1); KW[~wall]=5
np.save(OUT+'KW.npy',KW)
pi=Image.fromarray(KW.astype(np.uint8),'P'); pp=list(PAL.flatten())+[0,0,0]; pi.putpalette(pp+[0]*(768-len(pp)))
pi.save(OUT+'water.png',optimize=True,transparency=bytes([255]*5+[0]))
pal6=np.vstack([PAL,[[200,120,120]]]).astype(np.uint8)
b=pal6[KW].copy(); b[hid]=(b[hid]*0.8+np.array([255,255,255])*0.2).astype(np.uint8)
Image.fromarray(b).resize((W2,H2),Image.LANCZOS).save('/tmp/l_water.png')
print('hidden px',int(hid.sum()),'no-hit',int((bestd>1e8).sum()),'of',N)
