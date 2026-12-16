# Cut the shared triangulation into the foam shell and the water wall, give every vertex its depths, enforce the
# front-view order vertex by vertex (so it holds at every point of every triangle), and write the model.
import numpy as np, cv2, json, base64, gzip, sys
from scipy import ndimage as ndi
OUT='/home/claude/scratch/wave3d/'
PPU=2046/30.0; BASE=1200; ZS=4000.0; W,H=2304,1208
G_MIN=0.10        # foam surface in front of the wall by at least this much wherever both exist
T_MIN=0.02        # the two faces of each solid never touch (they close only where the texture is transparent)
foam=np.load(OUT+'foam.npy'); wall=np.load(OUT+'wall.npy')
F={n:np.load(OUT+n+'.npy') for n in ('zB','EW','EFo','EFu')}
# Each mesh reaches 2 px beyond its layer (that margin is transparent in the texture). There the depth simply continues
# the value at the nearest pixel of the layer, so no stray slopes appear right at the outline.
def extend(a,mask):
    m=mask.copy(); m[BASE:]=False
    i=ndi.distance_transform_edt(~m,return_distances=False,return_indices=True)
    return a[i[0],i[1]]
for n in ('EFo','EFu'): F[n]=extend(F[n],foam)
for n in ('EW','zB'): F[n]=extend(F[n],wall)
V=np.round(np.load(OUT+'all_v.npy')*8)/8; T=np.load(OUT+'all_f.npy')
P=np.load(OUT+'all_pts.npy'); E=np.load(OUT+'all_edges.npy'); ET=np.load(OUT+'all_etag.npy')
def samp(a,p):   # fields are sampled at pixel centres
    return cv2.remap(a.astype(np.float32),(p[:,0]-0.5).astype(np.float32).reshape(-1,1),(p[:,1]-0.5).astype(np.float32).reshape(-1,1),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).reshape(-1)
# ---- which region each triangle belongs to: even-odd test of its centroid against the outline of each region
a=V[T[:,0]]; b=V[T[:,1]]; c=V[T[:,2]]
area2=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0])
T=T[np.abs(area2)>1e-9]; a=V[T[:,0]]; b=V[T[:,1]]; c=V[T[:,2]]
cen=(a+b+c)/3
def inside(flag):
    s=E[(ET&flag)>0]; p=P[s[:,0]]; q=P[s[:,1]]
    out=np.zeros(len(cen),bool)
    for i in range(0,len(cen),1500):
        cx=cen[i:i+1500,0][:,None]; cy=cen[i:i+1500,1][:,None]
        cond=(p[None,:,1]>cy)!=(q[None,:,1]>cy)
        with np.errstate(divide='ignore',invalid='ignore'):
            xi=p[None,:,0]+(cy-p[None,:,1])*(q[None,:,0]-p[None,:,0])/(q[None,:,1]-p[None,:,1])
        out[i:i+1500]=(np.sum(cond&(xi>cx),axis=1)%2)==1
    return out
inF=inside(1)&(cen[:,1]<BASE); inW=inside(2)&(cen[:,1]<BASE)
TF=T[inF]; TW=T[inW]
print('triangles total',len(T),'foam',len(TF),'wall',len(TW),'both',int((inF&inW).sum()))
# ---- depths at every vertex of the shared triangulation
zo=samp(F['EFo'],V); zu=samp(F['EFu'],V); zf=samp(F['EW'],V); zb=samp(F['zB'],V)
uF=np.zeros(len(V),bool); uF[TF.ravel()]=True; uW=np.zeros(len(V),bool); uW[TW.ravel()]=True
both=uF&uW
# each solid closes at its own true edge: on the edge ring and in the transparent margin outside it, back = front
sdF=samp(np.load(OUT+'sd_1.npy'),V); sdW=samp(np.load(OUT+'sd_2.npy'),V)        # signed distance to the true edge of each layer (px, inside positive)
# The visible edge of a layer (where its texture turns transparent) lies within 0.6 px of sd = 0. The edge ring sits at 0.8 px,
# and any triangle that still reaches into the visible-edge zone is closed at all three corners.
EDGE=0.95; VIS=0.6; NEAR=0.95
def touches(Tm,mask):
    # Triangles that come within NEAR px of the centre of a transparent texel of their layer (= they can show a hole of the
    # print's outline, also with the texture's linear filter). A thin notch of the outline can reach in between two points of
    # the edge ring; where the back face is steep such a hole would be stretched into a long scratch when seen from the side.
    tr=~mask; tr[BASE:]=False
    ii=np.pad(tr,((1,0),(1,0))).astype(np.int64).cumsum(0).cumsum(1)
    A=V[Tm[:,0]]; B=V[Tm[:,1]]; C=V[Tm[:,2]]
    lo=np.floor(np.minimum(np.minimum(A,B),C)-1).astype(int); hi=np.ceil(np.maximum(np.maximum(A,B),C)+1).astype(int)
    x0=lo[:,0].clip(0,W); y0=lo[:,1].clip(0,H); x1=hi[:,0].clip(0,W); y1=hi[:,1].clip(0,H)
    cnt=ii[y1,x1]-ii[y0,x1]-ii[y1,x0]+ii[y0,x0]
    out=np.zeros(len(Tm),bool)
    def seg(p,a,b):
        ab=b-a; t=np.clip(((p-a)@ab)/max(float(ab@ab),1e-12),0,1); return np.hypot(*(p-(a+t[:,None]*ab)).T)
    for t in np.where(cnt>0)[0]:
        ys,xs=np.where(tr[y0[t]:y1[t],x0[t]:x1[t]])
        p=np.stack([xs+x0[t]+0.5,ys+y0[t]+0.5],1).astype(float); a,b,c=A[t],B[t],C[t]
        d=np.minimum(np.minimum(seg(p,a,b),seg(p,b,c)),seg(p,c,a))
        cr=lambda u,v,q: (v[0]-u[0])*(q[:,1]-u[1])-(v[1]-u[1])*(q[:,0]-u[0])
        s1,s2,s3=cr(a,b,p),cr(b,c,p),cr(c,a,p); ins=((s1>=0)&(s2>=0)&(s3>=0))|((s1<=0)&(s2<=0)&(s3<=0))
        out[t]=bool((ins|(d<=NEAR)).any())
    return out
def closed(sd,Tm,mask):
    c=sd<=EDGE; n0=int(c[np.unique(Tm)].sum())
    reach=Tm[(sd[Tm].min(1)<VIS)]; c[np.unique(reach)]=True; n1=int(c[np.unique(Tm)].sum())
    tch=touches(Tm,mask); c[np.unique(Tm[tch])]=True
    # make sure: no triangle has thickness anywhere inside the visible-edge zone, or anywhere a hole of the outline can show
    assert not (((sd[Tm].min(1)<VIS)|tch)&(~c[Tm]).any(1)).any()
    return c,n0,n1,int(c[np.unique(Tm)].sum())
cF,a0,a1,a2=closed(sdF,TF,foam); cW,b0,b1,b2=closed(sdW,TW,wall)
zu=np.where(cF,zo,zu); zb=np.where(cW,zf,zb)
print('closed at the edge: foam vertices %d (+%d by the triangle rule, +%d where a notch of the outline reaches in), wall vertices %d (+%d, +%d)'%(a0,a1-a0,a2-a1,b0,b1-b0,b2-b1))
lift=np.maximum(zf+G_MIN-zo,0)*both
print('foam lifted at %d shared vertices, max %.3f'%(int((lift>0).sum()),float(lift.max())))
zo=zo+lift
zu=np.minimum(zu,zo-T_MIN); zb=np.minimum(zb,zf-T_MIN)
q16=lambda z: np.clip(np.round(z*ZS),-32767,32767).astype(np.int16)
zo,zu,zf,zb=(q16(z) for z in (zo,zu,zf,zb))
# after rounding: re-assert the guarantees on the stored integers
gm=int(round(G_MIN*ZS)); tm=int(round(T_MIN*ZS))
fix=both&((zo.astype(int)-zf.astype(int))<gm); zo[fix]=(zf[fix].astype(int)+gm).astype(np.int16)
zu=np.minimum(zu.astype(int),zo.astype(int)-tm).astype(np.int16); zb=np.minimum(zb.astype(int),zf.astype(int)-tm).astype(np.int16)
assert ((zo.astype(int)-zf.astype(int))[both]>=gm).all() and ((zo.astype(int)-zu.astype(int))>=tm).all() and ((zf.astype(int)-zb.astype(int))>=tm).all()
# every triangle of the wall that lies under a foam triangle is the same triangle, so the order holds everywhere
def orient(Tm):
    a=V[Tm[:,0]]; b=V[Tm[:,1]]; c=V[Tm[:,2]]
    cr=(b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0])
    Tm=Tm.copy(); Tm[cr>0]=Tm[cr>0][:,[0,2,1]]; return Tm      # counter-clockwise seen from the front (image y is downwards)
def compact(Tm):
    used=np.zeros(len(V),bool); used[Tm.ravel()]=True; remap=-np.ones(len(V),np.int64); remap[used]=np.arange(used.sum())
    return np.where(used)[0],remap[Tm]
bufs=[]; meta={'size':[W,H],'baseY':BASE,'ppu':PPU,'zs':ZS,'xyScale':8,'gmin':G_MIN,'canon':json.load(open(OUT+'canon.json'))['canon'],'parts':{}}
off=0
def push(arr):
    global off
    b=arr.tobytes(); pad=(-len(b))%4; bufs.append(b+b'\0'*pad); o=off; off+=len(b)+pad; return [o,int(arr.size)]
caps_p=[];caps_i=[]
def cap(Vm,Tm,za,zb_):
    on=np.abs(Vm[:,1]-BASE)<0.01; e=set()
    for t in Tm:
        for i in range(3):
            a,b=int(t[i]),int(t[(i+1)%3])
            if on[a] and on[b]: e.add((min(a,b),max(a,b)))
    for a,b in e:
        base=sum(len(p) for p in caps_p)
        caps_p.append(np.array([[Vm[a,0],BASE,za[a]/ZS],[Vm[b,0],BASE,za[b]/ZS],[Vm[b,0],BASE,zb_[b]/ZS],[Vm[a,0],BASE,zb_[a]/ZS]],np.float32))
        caps_i.append(np.array([base,base+1,base+2,base,base+2,base+3],np.uint32))
# ---- foam shell
idF,TFc=compact(orient(TF)); VF=V[idF]
# distance from the foam's outline (px, in half-px steps), falling to zero toward the end of the wall behind the fan root:
# the underside of the hood turns from foam to water at a certain distance from its edge, the underside of the free claws stays foam
ud=np.minimum(np.clip(sdF[idF],0,127),0.5*samp(np.load(OUT+'d_close.npy'),VF))
assert len(VF)<65536
meta['parts']['foam']={'nv':len(VF),'nt':len(TFc),'xy':push(np.round(VF*8).astype(np.uint16)),'zo':push(zo[idF]),'zu':push(zu[idF]),
  'ud':push(np.round(ud*2).astype(np.uint8)),'idx':push(TFc.astype(np.uint16))}
cap(VF,TFc,zo[idF],zu[idF])
# ---- water wall
idW,TWc=compact(orient(TW)); VW=V[idW]
# The pattern of the back follows the distance from the crest line (the top outline of the wave). Down the rounded left
# shoulder the crest counts as further and further away (0.6 px per px of the way down), so the bands run out into the left
# end of the wave in wide curves, as they do into its right edge. The foam that caps the crest ends at the top of the
# shoulder (the shader thins it out over the last stretch before 'xs'): the left end below it is not a crest, it is where
# the picture cuts the wave off.
fold=np.load(OUT+'fold.npy'); tj=json.load(open(OUT+'tex.json')); bk=json.load(open(OUT+'back.json'))
xs0,ys0,AX,BY=tj['shoulder']; XS=2*xs0+8; YS=2*ys0-34; AXc=2*AX; BYc=2*BY       # the shoulder is a quarter ellipse: top (XS, YS), centre (XS, YS+BYc)
PADB=600; PEN=0.6; BIN=16.0
yy,xx=np.mgrid[0:H,0:W]
ph=np.linspace(0,np.pi/2,2001); arc_t=np.concatenate([[0],np.cumsum(np.hypot(AXc*np.cos(ph[1:]),BYc*np.sin(ph[1:]))*np.diff(ph))])
left=fold&(xx<XS)
phi=np.clip(np.arctan2((XS-xx)/AXc,np.maximum(YS+BYc-yy,1e-9)/BYc),0,np.pi/2)
arc=np.where(yy>YS+BYc,arc_t[-1]+(yy-(YS+BYc)),np.interp(phi,ph,arc_t))           # way down the shoulder and the left end (px)
dp=ndi.distance_transform_edt(~np.pad(fold&(xx>=XS),PADB)).astype(np.float32)   # continued beyond the canvas so the blur below has no border to bend at
kb=np.floor(arc/BIN).astype(int)
for k in np.unique(kb[left]):
    dp=np.minimum(dp,ndi.distance_transform_edt(~np.pad(left&(kb==k),PADB)).astype(np.float32)+PEN*(k+0.5)*BIN)
# A plain distance field has sharp elbows where the nearest point of the crest line jumps, so it is rounded with a blur whose
# radius grows with the distance (a quarter of it): next to the crest nothing changes, far from it the bands turn in wide curves.
sig=[0,6,12,24,48,96,192]
stack=np.stack([dp]+[cv2.GaussianBlur(dp,(0,0),s_) for s_ in sig[1:]])[:,PADB:-PADB,PADB:-PADB]
lv=np.interp(0.25*stack[0],sig,np.arange(len(sig))); i0=np.clip(np.floor(lv).astype(int),0,len(sig)-2); fr=(lv-i0).astype(np.float32)
dsm=(np.take_along_axis(stack,i0[None],0)[0]*(1-fr)+np.take_along_axis(stack,(i0+1)[None],0)[0]*fr).astype(np.float32)
dpl=stack[0].copy(); del stack,dp
np.save(OUT+'d_fold_round.npy',dsm)
print('crest distance for the pattern: rounded by max %.1f px, mean %.2f px inside the wall'%(float(np.abs(dsm-dpl)[wall].max()),float(np.abs(dsm-dpl)[wall].mean())))
Tsm=np.load(OUT+'Tsm.npy'); uin=np.load(OUT+'uin.npy')
sback=np.sqrt(samp(dsm,VW)**2+(0.5*samp(Tsm,VW)*PPU)**2)      # distance from the crest line measured over the back (depth counts half); the smooth dome only, not the ragged lip
# A small map for the pattern of the back, 1/8 of the canvas: R = px inside the dome's start line (-8..32, negative on the lip),
# G = distance from the crest line (0..255 px). The shader reads it at its own place (bands stop at the lip) and at the centre
# of every dot (a dot is drawn only if all of it lies on the dome, clear of the lip and of the foam cap).
BS=8; bw,bh=W//BS,H//BS
ur=cv2.GaussianBlur(uin,(0,0),2.0)[BS//2::BS,BS//2::BS][:bh,:bw]; dr=cv2.GaussianBlur(dsm,(0,0),2.0)[BS//2::BS,BS//2::BS][:bh,:bw]
bmap=np.stack([np.clip(np.round((ur+8)/40*255),0,255),np.clip(np.round(dr),0,255)],-1).astype(np.uint8)[::-1]      # bottom row first (texture v = 0 at the bottom)
meta['parts']['wall']={'nv':len(VW),'nt':len(TWc),'xy':push(np.round(VW*8).astype(np.uint16)),'zf':push(zf[idW]),'zb':push(zb[idW]),
  's':push(np.clip(np.round(sback*16),0,65535).astype(np.uint16)),'idx':push(TWc.astype(np.uint16))}
meta['back']={'w':bw,'h':bh,'map':push(np.ascontiguousarray(bmap)),'uMin':-8,'uRange':40,'lip':bk['T_F'],'xs':int(XS)}
cap(VW,TWc,zf[idW],zb[idW])
cp=np.vstack(caps_p); ci=np.concatenate(caps_i)
meta['parts']['caps']={'nv':len(cp),'pos':push(cp),'idx':push(ci.astype(np.uint16))}
blob=b''.join(bufs)
open(OUT+'wave3d.bin','wb').write(blob)
js='export default '+json.dumps({'meta':meta,'b64':base64.b64encode(blob).decode()})+';\n'
open(OUT+'wave3d.parts.js','w').write(js)      # the plain two-part model: the reference that pack.mjs compares its small file with
print('foam verts %d tris %d | wall verts %d tris %d | caps %d | plain: bin %.0f KB, js gz %.0f KB'%(len(VF),len(TFc),len(VW),len(TWc),len(cp),len(blob)/1024,len(gzip.compress(js.encode()))/1024))
# ---- the same model once more as ONE mesh: the vertices and triangles that the foam shell and the water wall share are
# listed once, every triangle carries a flag (1 = foam, 2 = wall, 3 = both). pack.mjs turns this into the small file that
# the site loads (wave3d.model.js), and checks that it unpacks to exactly the two parts written above. Run it after this script.
inU=inF|inW; idU,TUc=compact(orient(T[inU])); flU=(inF[inU].astype(np.uint8))|(inW[inU].astype(np.uint8)<<1)
def spread(ids,vals,dt):
    a=np.zeros(len(V),dt); a[ids]=vals; return a[idU]
sh={'xy':np.round(V[idU]*8).astype(np.uint16),'zo':spread(idF,zo[idF],np.int16),'zu':spread(idF,zu[idF],np.int16),
    'zf':spread(idW,zf[idW],np.int16),'zb':spread(idW,zb[idW],np.int16),
    's':spread(idW,np.clip(np.round(sback*16),0,65535).astype(np.uint16),np.uint16),'ud':spread(idF,np.round(ud*2).astype(np.uint8),np.uint8),
    'tri':TUc.astype(np.uint32),'flag':flU,'map':np.ascontiguousarray(bmap)}
sb=[]; so=0; sec={}
for k,a in sh.items():
    b=np.ascontiguousarray(a).tobytes(); pad=(-len(b))%4; sec[k]=[so,int(a.size)]; sb.append(b+b'\0'*pad); so+=len(b)+pad
open(OUT+'wave3d.shared.bin','wb').write(b''.join(sb))
m2={k:v for k,v in meta.items() if k not in ('parts','back')}; m2['back']={k:v for k,v in meta['back'].items() if k!='map'}
json.dump({'meta':m2,'nv':int(len(idU)),'nt':int(len(TUc)),'sections':sec},open(OUT+'wave3d.shared.json','w'))
print('shared mesh: verts %d tris %d (foam only %d, wall only %d, both %d)'%(len(idU),len(TUc),int((flU==1).sum()),int((flU==2).sum()),int((flU==3).sum())))
# ---- coverage below one pixel: every print pixel of each layer must lie completely under its mesh (checked on a 4x4 grid per pixel)
def cover(Vm,Tm,mask,name):
    S4=4; cv=np.zeros((H*S4,W*S4),np.uint8)
    cv2.fillPoly(cv,[np.round(Vm[t]*S4*16).astype(np.int32) for t in Tm],1,shift=4)
    m4=np.kron(mask[:BASE],np.ones((S4,S4),bool))
    miss=m4&(cv[:BASE*S4]==0)
    print(name,'sub-pixel samples not covered:',int(miss.sum()),'of',int(m4.sum()))
    if miss.any():
        ys,xs=np.where(miss); print('   at',sorted(set(zip((xs//S4).tolist(),(ys//S4).tolist())))[:10])
cover(VF,TFc,foam,'foam'); cover(VW,TWc,wall,'wall')
