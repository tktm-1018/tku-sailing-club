# Split the flat print into layers: foam shell (cream/pale + its ink) and water wall (navy/mid + its ink, dots),
# decide where the solid wall exists, and paint the water that is hidden behind the foam.
import numpy as np, cv2, json
from PIL import Image
from scipy import ndimage as ndi
from classify import PAL
OUT='/home/claude/scratch/wave3d/'
K=np.load(OUT+'K.npy'); S=np.load(OUT+'A.npy'); h,w=K.shape
yy,xx=np.mgrid[0:h,0:w]
cream=S&(K>=3); wat=S&((K==1)|(K==2)); line=S&(K==0)
foam=cream.copy(); water=wat.copy()
def ring_of(sl,comp,r=5):
    y0,y1=max(sl[0].start-r-1,0),min(sl[0].stop+r+1,h); x0,x1=max(sl[1].start-r-1,0),min(sl[1].stop+r+1,w)
    return (slice(y0,y1),slice(x0,x1))
# cream dots lying on the water -> water layer
cc,n=ndi.label(cream); objs=ndi.find_objects(cc); ndots=0
for i,sl in enumerate(objs,1):
    big=ring_of(sl,None); comp=cc[big]==i; a=comp.sum()
    if a>=900: continue
    rg=ndi.binary_dilation(comp,iterations=5)&~comp
    if (rg&~S[big]).any(): continue
    if (rg&(wat|line)[big]).sum()>0.7*rg.sum():
        foam[big][comp]=False; water[big][comp]=True; ndots+=1
# dark specks enclosed by foam -> foam layer
cc,n=ndi.label(wat); objs=ndi.find_objects(cc); nsp=0
for i,sl in enumerate(objs,1):
    big=ring_of(sl,None); comp=cc[big]==i; a=comp.sum()
    if a>=500: continue
    rg=ndi.binary_dilation(comp,iterations=5)&~comp
    if (rg&(cream|line)[big]).sum()>0.75*rg.sum() and (rg&cream[big]).sum()>0.35*rg.sum():
        water[big][comp]=False; foam[big][comp]=True; nsp+=1
# ink lines go with whichever layer surrounds them
f=cv2.GaussianBlur(foam.astype(np.float32),(0,0),3.0); g=cv2.GaussianBlur(water.astype(np.float32),(0,0),3.0)
lf=line&(f>=g)&((f+g)>0.02); lw=line&(f<g)&((f+g)>0.02); rest=line&~lf&~lw
idx=ndi.distance_transform_edt(~(foam|water),return_distances=False,return_indices=True)
near_foam=foam[idx[0],idx[1]]
lf|=rest&near_foam; lw|=rest&~near_foam
foam|=lf; water|=lw
# tidy tiny islands
for it in range(2):
    for a,b in ((foam,water),(water,foam)):
        cc,n=ndi.label(a); sz=ndi.sum(a,cc,range(1,n+1)); small=np.isin(cc,1+np.where(sz<40)[0])
        a[small]=False; b[small]=True
print('dots->water',ndots,'specks->foam',nsp,'foam px',int(foam.sum()),'water px',int(water.sum()))
# ---- where the solid wall exists: main body left of the fan root
cc,n=ndi.label(S); sz=ndi.sum(S,cc,range(1,n+1)); main=cc==(1+int(np.argmax(sz)))
CUT=[(745,-10),(798,120),(846,230),(858,335),(858,470),(1160,470),(1160,-10)]   # half-res coords of the fan zone
fan=np.zeros((h,w),np.uint8); cv2.fillPoly(fan,[np.array([(2*x,2*y) for x,y in CUT],np.int32)],1); fan=fan.astype(bool)
wall=main&~fan
stray=water&~wall
foam|=stray; water&=~stray
print('stray water moved to foam layer',int(stray.sum()))
edge0=S&~ndi.binary_erosion(S,border_value=1)
fold0=edge0&(xx<1490)
dfold0=ndi.distance_transform_edt(~fold0)
# small water marks that hug the crest outline are painted on the foam hood (not windows into the wall)
cc,n=ndi.label(water); mx=ndi.maximum(dfold0,cc,range(1,n+1)); near=np.isin(cc,1+np.where(np.array(mx)<170)[0])
foam|=near; water&=~near
# the white line that runs down the right edge of the wall is paint on the wall itself
rw0=edge0&wall&(yy>672)&(xx>1480)
drw0=ndi.distance_transform_edt(~rw0)
rimfoam=foam&wall&(drw0<26)&(yy>690)
foam&=~rimfoam; water|=rimfoam
print('crest marks -> foam',int(near.sum()),'| right rim line -> wall',int(rimfoam.sum()))
# fold line = outer outline of the back (top/left), where foam shell and wall meet
edge=S&~ndi.binary_erosion(S,border_value=1)
fold=edge&(xx<1490)
np.save(OUT+'foam.npy',foam); np.save(OUT+'water.npy',water); np.save(OUT+'wall.npy',wall); np.save(OUT+'fold.npy',fold); np.save(OUT+'fan.npy',fan&S)
# ---- water hidden behind the foam: continue the stripes (Telea follows the stripe direction)
vis=water&wall
base=np.where(K==2,255,0).astype(np.uint8)
nl=vis&((K==1)|(K==2))
idx=ndi.distance_transform_edt(~nl,return_distances=False,return_indices=True)
base=base[idx[0],idx[1]]
hid=(wall&~vis)
small=cv2.resize(base,(w//2,h//2),interpolation=cv2.INTER_AREA); hm=cv2.resize(hid.astype(np.uint8),(w//2,h//2),interpolation=cv2.INTER_NEAREST)
small=cv2.GaussianBlur(small,(0,0),1.5)
inp=cv2.inpaint(small,hm,6,cv2.INPAINT_TELEA)
inp=cv2.GaussianBlur(cv2.resize(inp,(w,h),interpolation=cv2.INTER_CUBIC),(0,0),2.0)
KW=K.copy(); KW[hid]=np.where(inp[hid]>118,2,1)
KW[~wall]=5
KF=np.where(foam,K,5).astype(np.uint8)
def savepal(P,name):
    pi=Image.fromarray(P.astype(np.uint8),'P'); pp=list(PAL.flatten())+[0,0,0]; pi.putpalette(pp+[0]*(768-len(pp)))
    pi.save(OUT+name,optimize=True,transparency=bytes([255]*5+[0]))
savepal(KF,'foam.png'); savepal(KW,'water.png'); np.save(OUT+'KW.npy',KW); np.save(OUT+'KF.npy',KF)
pal6=np.vstack([PAL,[[200,120,120]]]).astype(np.uint8)
a=pal6[KF]; b=pal6[KW]
# overlay: cut curve + fold
ov=pal6[np.where(S,K,5)].copy(); ov[foam]=(ov[foam]*0.55+np.array([255,170,60])*0.45).astype(np.uint8)
cv2.polylines(ov,[np.array([(2*x,2*y) for x,y in CUT[:5]],np.int32)],False,(255,0,0),3)
ov[ndi.binary_dilation(fold,iterations=2)]=(0,255,0)
for im_,nm in ((a,'l_foam'),(b,'l_water'),(ov,'l_over')):
    Image.fromarray(im_).resize((w//2,h//2),Image.LANCZOS).save('/tmp/%s.png'%nm)
