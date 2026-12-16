# Depth design of the wave (second version), all on the texture canvas (2304x1208), depths in world units (1 unit = 68.2 px).
#   AF : mid-surface of the foam shell (hood that leans toward the viewer, fan thrown forward)
#   tF : half thickness of the foam shell (lens-shaped: zero at every outline of the foam)
#   EW : front of the water wall (concave face, thick foot)        zB : back of the water wall (convex)
# Rule of this version: every surface that carries the print is never steeper than a fixed slope against the view rays
# of the canonical viewpoint, so the print is never stretched by more than about 1.7x when the wave is turned.
# The solid turns over at a crisp ridge (the outline), and each shell closes to zero thickness at its own outline.
import numpy as np, cv2, json, sys, time, os
from scipy import ndimage as ndi
from scipy.interpolate import RBFInterpolator
import scipy.sparse as sp, pyamg
from lip import lower_env, upper_env
OUT='/home/claude/scratch/wave3d/'
K=np.load(OUT+'K.npy'); S=np.load(OUT+'A.npy'); foam=np.load(OUT+'foam.npy'); wall=np.load(OUT+'wall.npy'); fold=np.load(OUT+'fold.npy')
h,w=K.shape; yy,xx=np.mgrid[0:h,0:w]; PPU=2046/30.0; CX=1152; BASE=1200
# The canonical viewpoint sits at the height of the base line (sea level): every view ray to the base line is then horizontal,
# so the model's foot is a flat horizontal plane and the wave stands on the sea surface. (The print's own horizon is lower still.)
CAN=(0.0,float(os.environ.get('WAVE_EYE_Y','0')),46.0)
L_A=0.70      # foam mid-surface, rise per unit of distance
L_T=0.60      # foam half thickness
L_W=1.10      # wall front
L_RAY_F=1.40  # final limit against the view rays, foam faces
L_RAY_W=1.25  # final limit against the view rays, wall front
def rim(d,R):
    s=np.clip(d/R,0,1); return np.sqrt(1-(1-s)**2)
def par(d,R):                       # rounded profile with a finite slope at the edge (2/R)
    s=np.clip(d/R,0,1); return 1-(1-s)**2
def sstep(a,b,x):
    t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def rbf(pts,smooth=0.0,kernel='thin_plate_spline'):
    p=np.array([(x,y) for x,y,v in pts],float); v=np.array([v for x,y,v in pts],float)
    f=RBFInterpolator(p/100.0,v,kernel=kernel,smoothing=smooth)
    gy,gx=np.mgrid[0:h//8+1,0:w//8+1]
    q=np.stack([gx.ravel()*4/100.0,gy.ravel()*4/100.0],1)       # coarse grid in half-res coords
    c=f(q).reshape(gy.shape).astype(np.float32)
    return cv2.resize(c,(w,h),interpolation=cv2.INTER_CUBIC)
# ---------------- view rays of the canonical viewpoint (for the final slope limit)
X0=(xx+0.5-CX)/PPU; Y0=(BASE-(yy+0.5))/PPU
Dn=np.sqrt((X0-CAN[0])**2+(Y0-CAN[1])**2+CAN[2]**2)
LOGD=np.log(Dn).astype(np.float32)
ANG=((CAN[2]/Dn)**1.5/(PPU*CAN[2])).astype(np.float32)        # angle between the rays of neighbouring pixels (radians)
to_w=lambda z: np.log(1-z/CAN[2]).astype(np.float32)+LOGD     # log distance from the viewpoint along the ray
from_w=lambda q: (CAN[2]*(1-np.exp(q-LOGD))).astype(np.float32)
ray_lower=lambda z,L: from_w(upper_env(to_w(z),L,cost_scale=ANG))   # keeps the far side, cuts what rises too fast toward the viewer
ray_upper=lambda z,L: from_w(lower_env(to_w(z),L,cost_scale=ANG))
def ray_slope(z):                                                    # slope against the view rays (0 = facing the viewpoint)
    q=to_w(z); gy,gx=np.gradient(q); return np.hypot(gx,gy)/ANG
T0=time.time()
# ---------------- distances
edge=S&~ndi.binary_erosion(S,border_value=1)
rw=edge&wall&(yy>672)&(xx>1480)
d_fold=ndi.distance_transform_edt(~fold).astype(np.float32)
d_rw=ndi.distance_transform_edt(~rw).astype(np.float32)
d_sil=np.minimum(d_fold,d_rw)
d_close=np.where(wall,ndi.distance_transform_edt(~(S&~wall)),0).astype(np.float32)   # inside the wall: distance to the foam that has no wall behind it
d_fin=ndi.distance_transform_edt(np.pad(foam,((0,200),(0,0)),mode='edge'))[:h].astype(np.float32)   # inside the foam, to its outline (base ignored)
# ---------------- foam mid-surface: plateau Z, leaning back to the ridge with a gentle, bounded slope
ZF=[(460,230,2.5),(520,170,2.8),(600,150,2.9),(700,140,2.9),(780,190,2.9),(830,240,2.8),
    (300,300,2.8),(400,250,2.7),(500,110,2.8),(650,70,2.9),(150,400,2.8),(60,430,2.6),
    (60,480,2.9),(200,440,3.1),(330,400,3.1),(450,440,3.2),(560,435,3.2),(680,450,3.1),(760,455,3.0),
    (570,360,2.9),(445,300,2.7),(150,520,3.05),(300,540,3.0),(80,570,2.9),(420,500,3.1),(600,480,3.2),(720,490,3.1),
    (800,100,2.9),(860,200,3.1),(870,300,3.1),(950,130,3.4),(960,260,3.6),(930,380,3.5),(1050,240,4.0),(1110,300,4.4),
    (1130,330,4.6),(1050,420,4.2),(1090,450,4.4),(1000,440,4.0),(880,60,3.2),(940,100,3.5),(847,428,3.0),
    (20,600,2.8),(790,600,3.0),(1152,0,3.6),(1152,604,4.4),(0,0,2.6),(400,600,3.0)]
Z=rbf(ZF,smooth=0.3)
AF0=Z*par(d_fold,480.0)
rng=np.random.default_rng(7); nz=cv2.GaussianBlur(rng.standard_normal((h,w)).astype(np.float32),(0,0),38); nz/=np.abs(nz).max()
fanw=sstep(1560,1800,xx.astype(np.float32))*sstep(0,200,d_fold)
AF0=AF0+0.40*nz*fanw                                   # gentle depth variety between neighbouring claws of the fan
AF=lower_env(AF0,L_A/PPU)
print('AF  %.1fs  lowered by max %.2f, mean %.3f on foam'%(time.time()-T0,float((AF0-AF)[foam].max()),float((AF0-AF)[foam].mean())))
# ---------------- foam half thickness: round cross sections from the torsion function, then cut to a lens (zero at the outline)
m=foam.copy(); idx=-np.ones((h,w),np.int64); idx[m]=np.arange(m.sum()); N=int(m.sum())
ys,xs=np.where(m); diag=np.zeros(N); rows=[];cols=[]
for dy,dx in ((0,1),(0,-1),(1,0),(-1,0)):
    y2=ys+dy; x2=xs+dx
    inb=(y2>=0)&(y2<h)&(x2>=0)&(x2<w)
    nb=np.full(N,-1,np.int64); nb[inb]=idx[y2[inb],x2[inb]]
    neumann=(y2>=h)                      # the base is not an edge of the foam
    diag+=np.where(neumann,0,1)
    ok=nb>=0; rows.append(np.arange(N)[ok]); cols.append(nb[ok])
rows=np.concatenate(rows); cols=np.concatenate(cols)
Lm=sp.csr_matrix((-np.ones(len(rows)),(rows,cols)),shape=(N,N))+sp.diags(diag)
ml=pyamg.smoothed_aggregation_solver(Lm,max_coarse=500)
u=ml.solve(np.ones(N),tol=1e-7,maxiter=60)
U=np.zeros((h,w),np.float32); U[m]=np.maximum(u,0)
RC=0.42*PPU
tpx=RC*np.tanh(np.sqrt(2*U)/RC)
ink=foam&(K==0)&~ndi.binary_dilation(~S,iterations=6)
cc_,n_=ndi.label(ink); sz_=ndi.sum(ink,cc_,range(1,n_+1)); ink=np.isin(cc_,1+np.where(sz_>=60)[0])
d_ink=ndi.distance_transform_edt(~ink).astype(np.float32)
tpx*=0.72+0.28*sstep(1.5,8.0,d_ink)                     # shallow grooves along the ink lines
tpx=np.where(foam,tpx,0).astype(np.float32)
tl=lower_env(tpx,L_T)
tF=(tl/PPU).astype(np.float32)
print('tF  %.1fs  max %.2f (was %.2f)'%(time.time()-T0,float(tF.max()),float(tpx.max()/PPU)))
EFo=AF+tF; EFu=AF-tF
# ---------------- water wall front
EWk=[(60,600,2.7),(250,600,2.85),(500,600,2.9),(700,600,2.85),(790,600,2.8),(100,540,2.7),(300,520,2.75),(500,510,2.8),(650,520,2.8),(760,520,2.7),
     (200,450,2.7),(330,410,2.6),(450,445,2.8),(560,440,2.8),(680,455,2.75),
     (560,400,2.4),(560,350,1.3),(560,300,0.3),(560,250,-0.5),(560,200,-0.8),
     (650,400,2.3),(650,360,1.4),(650,320,0.5),(650,280,-0.3),(650,240,-0.8),(650,180,-1.0),
     (740,430,2.4),(740,380,1.5),(740,330,0.6),(740,280,-0.2),(740,230,-0.8),(740,180,-1.0),
     (470,330,0.6),(460,280,-0.2),(470,230,-0.6),(500,200,-0.8),(810,250,-0.6),(820,300,0.0),
     (800,350,0.7),(790,400,1.5),(780,450,2.2),(775,500,2.6),(775,560,2.8),
     (600,100,-0.8),(700,80,-0.8),(500,130,-0.6),(760,100,-0.7),
     (400,280,-0.2),(350,330,1.0),(280,350,2.3),(60,400,2.5),(40,500,2.6),(150,480,2.7),(200,250,2.0),(350,150,0.5),(100,350,2.4),
     (900,300,0.0),(900,100,-0.5),(900,500,2.0),(1152,300,0.0),(0,300,2.4),(0,0,1.5),(600,0,-0.6),(1152,604,2.0)]
EWt=rbf(EWk,smooth=0.05)
EW1=EWt*par(d_fold,300.0)*par(d_rw,300.0)*np.where(wall,par(d_close,220.0),1.0)
# under the foam the wall stays just below the foam surface at the foam's edges and further below inside
lim=np.where(foam,EFo-(0.12+0.5*sstep(8.0,50.0,d_fin)),np.inf)
kk=0.06
EW2=np.where(foam,-kk*np.logaddexp(-EW1/kk,-np.where(foam,lim,0)/kk),EW1)
EW2=np.minimum(EW2,lim)
EW=lower_env(EW2.astype(np.float32),L_W/PPU)
print('EW  %.1fs  lowered by max %.2f, mean %.3f on wall'%(time.time()-T0,float((EW2-EW)[wall].max()),float((EW2-EW)[wall].mean())))
# ---------------- final limit against the view rays (the fields above are limited against the picture plane, which is almost the same)
EFo=ray_lower(EFo,L_RAY_F)
EFu=np.minimum(ray_upper(EFu,L_RAY_F),EFo)
EW=ray_lower(np.minimum(EW,np.where(foam,EFo-0.12,np.inf)).astype(np.float32),L_RAY_W)
print('ray %.1fs'%(time.time()-T0))
# ---------------- back of the wall: a thin lip along the true outline, and inside it a rounded dome
# The outline of the print is ragged (teeth and notches of 3 to 15 px, and the pixel staircase). A back that is steep right
# at the outline carries every tooth far into the depth as a flute, and flutes cut the dots and bend the bands of the back.
# So the back is built from two parts:
#   F : a lip that follows the true outline, a wedge that reaches its full thickness T_F within A_F px;
#   D : a dome that starts on a SMOOTH line about 8 px inside the outline (the ragged teeth lie outside that line) and rises
#       from it with a continuous slope: flat at the start, then almost a quarter circle.
# Everything ragged stays inside the lip, which is only T_F deep.
mp=np.pad(wall,((0,300),(0,0)),mode='edge')                         # the base is not an edge
d_e=np.maximum(cv2.GaussianBlur(np.where(wall,ndi.distance_transform_edt(mp)[:h]-0.5,0.5-ndi.distance_transform_edt(~mp)[:h]).astype(np.float32),(0,0),1.0),0)   # px inside the true edge of the wall
T_F=0.09; A_F=6.0; A_IN=8.2; S0=5.0; R_SKY=170.0; R_FOAM=110.0; Q_E=0.10
def smooth_dist(src,k=0.3,sig=(S0,8,12,24,48,96,192),PADB=600):
    # distance to `src`, blurred with a radius of at least S0 px that grows with the distance (k of it): smooth right from the
    # outline on, and without the creases a plain distance has where the nearest point of the outline jumps
    d=ndi.distance_transform_edt(~np.pad(src,PADB)).astype(np.float32)        # continued beyond the canvas: no border for the blur to bend at
    st=np.stack([cv2.GaussianBlur(d,(0,0),s_) for s_ in sig])[:,PADB:-PADB,PADB:-PADB]
    lv=np.interp(np.maximum(k*d[PADB:-PADB,PADB:-PADB],sig[0]),sig,np.arange(len(sig))); i0=np.clip(np.floor(lv).astype(int),0,len(sig)-2); fr=(lv-i0).astype(np.float32)
    return np.take_along_axis(st,i0[None],0)[0]*(1-fr)+np.take_along_axis(st,(i0+1)[None],0)[0]*fr
sky=wall&~ndi.binary_erosion(wall,border_value=1)&ndi.binary_dilation(~S)     # the wall's outline against the sky (crest, left end, right edge)
w1=smooth_dist(sky)-A_IN; w2=smooth_dist(S&~wall)-A_IN                # px inside the smooth start line (negative outside it): toward the sky outline / toward the foam that has no wall behind it
u1=np.maximum(w1,0); u2=np.maximum(w2,0)
def dome(s):                         # 0 at the start line with zero slope, then close to a quarter circle, 1 from s = 1 on
    s=np.clip(s,0,1); return (1-(1-s)**3)*sstep(0,Q_E,s)
Qd=np.where(wall,dome(u1/R_SKY)*dome(u2/R_FOAM),0).astype(np.float32)
Bk=1.4+2.8*np.clip(yy/1208.0,0,1)**0.8
D=Bk*Qd
F=T_F*par(d_e,A_F)
gate=sstep(2.0,7.0,d_e)              # the dome never reaches the true edge, also where a slit of the outline cuts into it
zB=-(F+gate*D)
zB=np.minimum(zB,EW-0.03)
Tsm=(T_F+D).astype(np.float32)       # the smooth part of the back's depth (for the pattern of the back)
uin=np.where(wall,np.minimum(w1,w2),-A_IN).astype(np.float32)        # px inside the dome's start line, negative on the lip (for the pattern of the back)
print('back %.1fs  dome starts %.1f px inside a straight edge; where the dome has started the gate is below 1 on %d px (max dome depth lost there %.3f)'%(time.time()-T0,A_IN,int(((gate<0.999)&(D>1e-4)&wall).sum()),float(((1-gate)*D)[wall].max())))
np.save(OUT+'Qd.npy',Qd); np.save(OUT+'Tsm.npy',Tsm); np.save(OUT+'uin.npy',uin); np.save(OUT+'d_e.npy',d_e.astype(np.float32))
json.dump({'T_F':T_F,'A_F':A_F,'A_IN':A_IN},open(OUT+'back.json','w'))
for nm,a in (('zB',zB),('EW',EW),('AF',AF),('tF',tF),('EFo',EFo),('EFu',EFu)): np.save(OUT+nm+'.npy',a.astype(np.float32))
np.save(OUT+'d_sil.npy',d_sil); np.save(OUT+'d_fold.npy',d_fold); np.save(OUT+'d_fin.npy',d_fin); np.save(OUT+'d_close.npy',d_close)
json.dump({'canon':list(CAN)},open(OUT+'canon.json','w'))
print('ranges zB %.2f..%.2f EW %.2f..%.2f EFo %.2f..%.2f EFu %.2f..%.2f tF max %.2f'%(zB[wall].min(),zB[wall].max(),EW[wall].min(),EW[wall].max(),EFo[foam].min(),EFo[foam].max(),EFu[foam].min(),EFu[foam].max(),tF.max()))
both=foam&wall
print('foam in front of wall: min gap %.3f | shell thickness max %.2f | wall thickness min %.3f max %.2f'%(float((EFo-EW)[both].min()),float((EFo-EFu)[foam].max()),float((EW-zB)[wall].min()),float((EW-zB)[wall].max())))
# ---------------- report: slope against the view rays
def rep(n,a,msk):
    s=ray_slope(a); k=cv2.erode(msk.astype(np.uint8),np.ones((3,3),np.uint8))>0; v=s[k]
    print('%-4s slope vs rays: median %.2f  p99 %.2f  max %.2f  -> stretch of the print at most %.2fx'%(n,np.median(v),np.percentile(v,99),v.max(),np.sqrt(1+v.max()**2)))
    return s,k
sO,kO=rep('EFo',EFo,foam); rep('EFu',EFu,foam); sW,kW=rep('EW',EW,wall)
img=np.zeros((h,w,3),np.uint8); img[...]=(60,60,60)
for s_,k_ in ((sW,kW&~foam),(sO,kO)):
    cm=cv2.applyColorMap((np.clip(s_/4.0,0,1)*255).astype(np.uint8),cv2.COLORMAP_TURBO); img[k_]=cm[k_]
cv2.imwrite('/tmp/slope_v2.png',cv2.resize(img,(w//2,h//2),interpolation=cv2.INTER_AREA))
front=np.where(foam,EFo,np.where(wall,EW,np.nan))
v=np.clip((front+1.5)/6.5,0,1); v=np.nan_to_num(v,nan=0)
cm=cv2.applyColorMap((v*255).astype(np.uint8),cv2.COLORMAP_TURBO); cm[~S]=(60,60,60)
cv2.imwrite('/tmp/f_depth.png',cv2.resize(cm,(w//2,h//2),interpolation=cv2.INTER_AREA))
cols_=[300,470,600,760,1100,1300,1480,1640,1900,2100]
sc=34; pan=np.full((h//2+20,len(cols_)*300,3),255,np.uint8)
for i,x in enumerate(cols_):
    ox=i*300+150
    cv2.line(pan,(ox,0),(ox,h//2),(220,220,220),1)
    cv2.putText(pan,'x=%d'%x,(ox-140,14),cv2.FONT_HERSHEY_SIMPLEX,0.45,(0,0,0),1)
    for arr,msk,col in ((zB,wall,(0,0,0)),(EW,wall,(160,60,20)),(EFu,foam,(0,160,255)),(EFo,foam,(40,40,220))):
        ysl=np.where(msk[:,x])[0]
        for y in ysl[::2]:
            px=int(ox+arr[y,x]*sc)
            if 0<=px<pan.shape[1]: pan[y//2,px]=col; pan[y//2,min(px+1,pan.shape[1]-1)]=col
cv2.imwrite('/tmp/f_sect.png',pan)
print('done %.1fs'%(time.time()-T0))
