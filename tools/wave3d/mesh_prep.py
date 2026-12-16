# Points and boundary constraints for ONE triangulation shared by the foam shell and the water wall.
# Both solids are cut out of the same triangles wherever they overlap, so "foam in front of wall" can be guaranteed
# vertex by vertex (and therefore at every point), and each outline is 2 px outside the true edge so that every
# print pixel is covered completely (no gaps below one pixel).
# Coordinates: texture px, pixel (x, y) covers [x, x+1) x [y, y+1); the base line is y = BASE.
import numpy as np, cv2, sys
from scipy import ndimage as ndi
OUT='/home/claude/scratch/wave3d/'
BASE=1200; EPS=1.3; MAXSEG=11.0
foam=np.load(OUT+'foam.npy'); wall=np.load(OUT+'wall.npy'); h,w=foam.shape
EFo=np.load(OUT+'EFo.npy'); EW=np.load(OUT+'EW.npy')
st=np.ones((3,3),bool)
def region(mask):
    m=ndi.binary_dilation(mask,structure=st,iterations=2); m[BASE:]=False
    inv=~m; inv[BASE:]=True
    cc,n=ndi.label(inv); sz=ndi.sum(inv,cc,range(1,n+1)); m|=np.isin(cc,1+np.where(sz<10)[0]); m[BASE:]=False
    return m
RF=region(foam); RW=region(wall)
np.save(OUT+'RF.npy',RF); np.save(OUT+'RW.npy',RW)
Lb=np.zeros((h+2,w+2),np.uint8); Lb[1:-1,1:-1]=RF.astype(np.uint8)+2*RW.astype(np.uint8)
# ---- cracks between pixels with different labels (lattice node (x, y) = top-left corner of pixel (x, y))
segs=[]   # (node a, node b, label pair)
ys,xs=np.where(Lb[:-1,:]!=Lb[1:,:])            # horizontal crack under padded row ys (= lattice y = ys), padded col xs -> x = xs-1
for y,x in zip(ys.tolist(),xs.tolist()):
    segs.append(((x-1,y),(x,y),(int(Lb[y,x]),int(Lb[y+1,x]))))
ys,xs=np.where(Lb[:,:-1]!=Lb[:,1:])            # vertical crack right of padded col xs (= lattice x = xs)
for y,x in zip(ys.tolist(),xs.tolist()):
    segs.append(((x,y-1),(x,y),(int(Lb[y,x]),int(Lb[y,x+1]))))
adj={}
for i,(a,b,l) in enumerate(segs):
    adj.setdefault(a,[]).append(i); adj.setdefault(b,[]).append(i)
used=np.zeros(len(segs),bool)
def pairkey(l): return (min(l),max(l))
def walk(start,si,loop):
    """follow the crack chain from node `start` along segment si until a junction (degree != 2) or back to start.
    A chain that starts at a junction keeps both end points when it is simplified, even if it returns to the same junction."""
    pts=[start]; cur=start; key=pairkey(segs[si][2])
    while True:
        used[si]=True
        a,b,l=segs[si]; nxt=b if a==cur else a
        pts.append(nxt); cur=nxt
        if cur==start: return pts,key,loop
        nb=[j for j in adj[cur] if not used[j]]
        if len(adj[cur])!=2 or not nb: return pts,key,False
        if pairkey(segs[nb[0]][2])!=key: return pts,key,False
        si=nb[0]
chains=[]
for node,lst in adj.items():
    if len(lst)!=2 or pairkey(segs[lst[0]][2])!=pairkey(segs[lst[1]][2]):   # junction
        for si in lst:
            if not used[si]: chains.append(walk(node,si,False))
for si in range(len(segs)):
    if not used[si]: chains.append(walk(segs[si][0],si,True))
print('cracks',len(segs),'chains',len(chains),'closed',sum(1 for c in chains if c[2]))
# ---- simplify each chain once; every outline that uses it gets exactly the same points
pts=[]; pid={}; edges=[]; etag=[]
def P(p):
    p=(round(float(p[0])*8)/8,round(float(p[1])*8)/8)
    if p not in pid: pid[p]=len(pts); pts.append(p)
    return pid[p]
for cpts,key,closed in chains:
    c=np.array(cpts,np.float32)
    if closed:
        a=cv2.approxPolyDP(c[:-1].reshape(-1,1,2),EPS,True)[:,0,:]
        if len(a)<3:
            x0,y0=c.min(0); x1,y1=c.max(0); a=np.array([(x0,y0),(x1,y0),(x1,y1),(x0,y1)],np.float32)
        loop=list(a)+[a[0]]
    elif cpts[0]==cpts[-1]:
        # a loop hanging on a junction: simplify it as two open halves so that both ends stay on the junction
        k=int(np.argmax(np.hypot(*(c-c[0]).T)))
        a1=cv2.approxPolyDP(c[:k+1].reshape(-1,1,2),EPS,False)[:,0,:]; a2=cv2.approxPolyDP(c[k:].reshape(-1,1,2),EPS,False)[:,0,:]
        loop=list(a1)+list(a2[1:])
    else:
        a=cv2.approxPolyDP(c.reshape(-1,1,2),EPS,False)[:,0,:]; loop=list(a)
    tag=(1 if (key[0]&1)!=(key[1]&1) else 0)|(2 if (key[0]&2)!=(key[1]&2) else 0)
    for i in range(len(loop)-1):
        a_=np.asarray(loop[i],np.float64); b_=np.asarray(loop[i+1],np.float64); L=np.hypot(*(b_-a_)); k=max(1,int(np.ceil(L/MAXSEG)))
        prev=P(a_)
        for j in range(1,k+1):
            cur=P(a_+(b_-a_)*j/k)
            if cur!=prev: edges.append((prev,cur)); etag.append(tag)
            prev=cur
B=np.array(pts,np.float64); E=np.array(edges,np.int32); ET=np.array(etag,np.uint8)
import collections
for flag in (1,2):
    dg=collections.Counter(E[(ET&flag)>0].ravel().tolist()); odd=[i for i,d_ in dg.items() if d_%2]
    assert not odd,('open outline',flag,[tuple(B[i]) for i in odd[:8]])
print('outline points',len(B),'constraint edges',len(E),'foam',int((ET&1).astype(bool).sum()),'wall',int((ET&2).astype(bool).sum()))
# ---- free points
def bil(a,x,y):      # a is sampled at pixel centres: texture position (x, y) -> array index (x-0.5, y-0.5)
    return cv2.remap(a,(x-0.5).astype(np.float32).reshape(-1,1),(y-0.5).astype(np.float32).reshape(-1,1),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).reshape(-1)
free=[]
ring_pts=[]; ring_edges=[]      # the edge ring of each layer (R0 px inside its true edge): fixed points joined by constraint edges
R0=0.8
def layer_points(mask,flag,aligned,rings,dens):
    mp=np.pad(mask,((0,300),(0,0)),mode='edge'); mp[:h][BASE:]=mask[BASE-1]      # the base is not an edge
    din=ndi.distance_transform_edt(mp)[:h]; dout=ndi.distance_transform_edt(~mp)[:h]
    sd=cv2.GaussianBlur(np.where(mp[:h],din-0.5,0.5-dout).astype(np.float32),(0,0),1.0)   # signed distance to the true edge
    np.save(OUT+'sd_%d.npy'%flag,sd)
    gy,gx=np.gradient(sd)
    on=np.zeros(len(B),bool); on[E[(ET&flag)>0].ravel()]=True
    sel=on&(B[:,1]<BASE-1.5)
    for ri,r in enumerate(aligned):
        q=B[sel].copy()
        for it in range(8):
            v=bil(sd,q[:,0],q[:,1]); g=np.stack([bil(gx,q[:,0],q[:,1]),bil(gy,q[:,0],q[:,1])],1)
            g/=np.maximum(np.linalg.norm(g,axis=1,keepdims=True),1e-6)
            q+=np.clip((r-v),-6,6)[:,None]*g
        v=bil(sd,q[:,0],q[:,1]); ok=(np.abs(v-r)<(0.25 if ri==0 else 0.6))&(q[:,1]<BASE-1)&(q[:,0]>0.5)&(q[:,0]<w-0.5)&(q[:,1]>0.5)
        if ri==0:
            # the first ring follows the outline point by point; neighbours on the outline stay neighbours on the ring.
            # These edges are constraints of the triangulation, so no triangle reaches from the transparent margin across the ring.
            # Where the outline runs down to the base, the ring is continued straight down to the base line.
            pos={int(i):k for k,i in enumerate(np.where(sel)[0])}; n0=len(ring_pts)
            qr=np.round(q*8)/8
            for a_,b_ in E[(ET&flag)>0].tolist():
                ia=pos.get(a_); ib=pos.get(b_)
                if ia is not None and ib is not None and ok[ia] and ok[ib]:
                    if tuple(qr[ia])!=tuple(qr[ib]): ring_edges.append((tuple(qr[ia]),tuple(qr[ib])))
                elif (ia is None)!=(ib is None):
                    k=ia if ia is not None else ib
                    if ok[k] and qr[k,1]<BASE-0.2: ring_edges.append((tuple(qr[k]),(float(qr[k,0]),float(BASE))))
            ring_pts.extend(map(tuple,qr[ok]))
            print('  edge ring of layer',flag,': points',int(ok.sum()),'of',int(sel.sum()),'| edges so far',len(ring_edges))
        else:
            free.append(q[ok])
    d=din.copy(); d[~mask]=0
    for dist,step in rings:
        cs2,_=cv2.findContours((d>=dist).astype(np.uint8),cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE)
        for c in cs2:
            c=c[:,0,:].astype(np.float64)+0.5
            if len(c)<4: continue
            seg=np.hypot(*np.diff(np.vstack([c,c[:1]]),axis=0).T); s=np.concatenate([[0],np.cumsum(seg)]); L=s[-1]
            k=max(1,int(round(L/step))); t=(np.arange(k)+0.5)*L/k
            xi=np.interp(t,s,np.append(c[:,0],c[0,0])); yi=np.interp(t,s,np.append(c[:,1],c[0,1]))
            okr=yi<BASE-1; free.append(np.stack([xi[okr],yi[okr]],1))
    for sp,where,dmin in dens:
        gy_,gx_=np.mgrid[sp//2:h:sp,sp//2:w:sp]
        gx_=gx_+((gy_//sp)%2)*(sp//2); okg=(gx_<w)&(gy_<BASE-2); gx_=gx_[okg]; gy_=gy_[okg]
        keep=(d[gy_,gx_]>=dmin)&where[gy_,gx_]
        free.append(np.stack([gx_[keep]+0.5,gy_[keep]+0.5],1).astype(np.float64))
ones=np.ones(foam.shape,bool)
layer_points(foam,1,[R0,2.5,6.0],[(12,15),(24,24)],[(34,ones,34)])      # the first ring lies just inside the true edge: up to it each shell is closed
vis=wall&~foam
layer_points(wall,2,[R0,2.4,4.2,6.0],[],                              # the lip of the wall's back follows the true edge
             [(28,ndi.binary_dilation(vis,iterations=20),14),(44,ones,40)])
# The dome of the wall's back starts on a smooth line inside the lip (fields2). Its rings are lines of equal height of the dome,
# close together where it rises steeply, so the triangles follow its roundness instead of the ragged outline.
from skimage import measure
Qd=np.load(OUT+'Qd.npy'); R_SKY=170.0; Q_E=0.10
def dome(s_):
    t_=min(max(s_/Q_E,0.0),1.0); return (1-(1-s_)**3)*t_*t_*(3-2*t_)
SL=[0.004,0.012,0.024,0.04,0.058,0.08,0.105,0.135,0.17,0.215,0.27,0.34,0.43,0.54,0.68,0.85]
nring=0
for i,s_ in enumerate(SL):
    gap=R_SKY*((SL[i+1] if i+1<len(SL) else 1.0)-(SL[i-1] if i else 0.0))/2
    step=float(np.clip(2.2*gap,6.0,30.0))
    for c in measure.find_contours(Qd,dome(s_)):
        c=c[:,::-1]+0.5                                                     # (row, col) of pixel centres -> texture (x, y)
        seg=np.hypot(*np.diff(c,axis=0).T); sl=np.concatenate([[0],np.cumsum(seg)]); L=sl[-1]
        if L<step: continue
        k=max(3,int(round(L/step))); t=(np.arange(k)+(0.5 if i%2 else 0.0))*L/k
        q=np.stack([np.interp(t,sl,c[:,0]),np.interp(t,sl,c[:,1])],1)
        q=q[q[:,1]<BASE-1]; free.append(q); nring+=len(q)
print('  dome rings of the wall back:',len(SL),'levels,',nring,'points')
free=np.round(np.vstack(free)*8)/8
# thin out: one free point per 2.4 px cell, none right next to an outline point, none outside both regions
q=np.floor(free/2.4).astype(np.int64); _,ui=np.unique(q[:,0]*100000+q[:,1],return_index=True); free=free[np.sort(ui)]
# the edge rings join the fixed points (same index table as the outline); their edges carry tag 0 (they bound no region)
nB=len(B)
for a_,b_ in ring_edges:
    ia=P(a_); ib=P(b_)
    if ia!=ib: edges.append((ia,ib)); etag.append(0)
for p_ in ring_pts: P(p_)
B2=np.array(pts,np.float64); E=np.array(edges,np.int32); ET=np.array(etag,np.uint8)
bm=np.zeros((h+4,w+4),bool); bi=np.floor(B2).astype(int); bm[np.clip(bi[:,1],0,h+3),np.clip(bi[:,0],0,w+3)]=True
bd=ndi.distance_transform_edt(~bm); fi=np.floor(free).astype(int)
inside=(RF|RW)[np.clip(fi[:,1],0,h-1),np.clip(fi[:,0],0,w-1)]
free=free[(bd[np.clip(fi[:,1],0,h+3),np.clip(fi[:,0],0,w+3)]>1.6)&inside]
Pall=np.vstack([B2,free])
np.save(OUT+'all_pts.npy',Pall); np.save(OUT+'all_edges.npy',E); np.save(OUT+'all_etag.npy',ET)
print('total points',len(Pall),'(outline',nB,'+ edge rings',len(B2)-nB,'+ free',len(free),') | constraint edges',len(E),'of which ring',int((ET==0).sum()))
