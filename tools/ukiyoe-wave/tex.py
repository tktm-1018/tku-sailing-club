import numpy as np, cv2, sys
from PIL import Image
from scipy import ndimage as ndi
lbl=np.load('lbl2.npy'); wave=np.load('wave_mask.npy'); H,W=lbl.shape
s=1.3333; D=lambda v:int(v*s)
# remap: paper/wood->cream, gray->pale
m={0:0,1:1,2:2,3:3,4:4,5:4,6:3,7:4}
k=np.vectorize(m.get)(lbl)
im=np.array(Image.open('crop0.png').convert('RGB'))
hsv=cv2.cvtColor(cv2.GaussianBlur(im,(3,3),0),cv2.COLOR_RGB2HSV_FULL).astype(np.float32)/255
h_,s_,v_=hsv[...,0],hsv[...,1],hsv[...,2]
light=np.isin(lbl,[3,4,5,6,7])
k[light&(h_>0.3)&(h_<0.62)&(v_>0.58)&(v_<0.93)&(s_>0.06)]=3
k[(lbl==6)&(v_<0.55)]=0
k[light&~((h_>0.3)&(h_<0.62)&(v_>0.58)&(v_<0.93)&(s_>0.06))&(v_>0.55)]=4
# remove small specks per class
lab=k.copy()
for i in range(5):
    cc,n=ndi.label(k==i); sz=ndi.sum(k==i,cc,range(1,n+1))
    small=np.isin(cc,1+np.where(sz<(10 if i!=0 else 6))[0]); lab[small]=-1
idx=ndi.distance_transform_edt(lab<0,return_distances=False,return_indices=True)
k=lab[idx[0],idx[1]]
# isolated speck cleanup of mid inside navy etc: mode filter 5x5 weighted
ys,xs=np.where(wave); x0,y0,x1,y1=xs.min()-4,ys.min()-4,xs.max()+5,ys.max()+5
k=k[y0:y1,x0:x1]; wv=wave[y0:y1,x0:x1].astype(np.float32)
SC=2
pal=np.array([[0x17,0x24,0x40],[0x1e,0x3a,0x64],[0x2f,0x65,0x96],[0xa9,0xc6,0xd3],[0xf6,0xf1,0xe0]],np.uint8)
oh=[cv2.resize((k==i).astype(np.float32),None,fx=SC,fy=SC,interpolation=cv2.INTER_CUBIC) for i in range(5)]
oh=[cv2.GaussianBlur(o,(0,0),1.1) for o in oh]
# keep thin lines: boost line weight
oh[0]*=1.35
K=np.argmax(np.stack(oh),0)
A=cv2.GaussianBlur(cv2.resize(wv,None,fx=SC,fy=SC,interpolation=cv2.INTER_CUBIC),(0,0),1.0)>0.5
h,w=K.shape; print('tex',w,h,'origin',x0,y0)
yy,xx=np.mgrid[0:h,0:w]
gx=xx/SC+x0; gy=yy/SC+y0   # crop coords
# left end: the back of the wave slopes down into the sea (no vertical cut)
ys_,xs_=np.where(A); 
col=np.where(A[:,8])[0]; y0e=col.min() if len(col) else 600
P0=np.array([0.0,y0e]); P1=np.array([330.0,1200.0])
dvec=P1-P0; side=(xx-P0[0])*dvec[1]-(yy-P0[1])*dvec[0]
A&=~(side<0)
edge=A&(side<dvec.__abs__().sum()*2.2)&(side>=0)
K[edge]=0
# continuous outline along the top of the back slope
for xcol in range(w):
    if gx[0,xcol]>D(560): break
    ys=np.where(A[:,xcol])[0]
    if len(ys): K[ys[0]:ys[0]+4,xcol]=0
crest=(gx>D(600))&(gy<D(380))
foam=(gx<D(330))&(gy>D(290))
def save(name,mask):
    rgba=np.zeros((h,w,4),np.uint8); rgba[...,:3]=pal[K]; rgba[...,3]=np.where(mask,255,0)
    ys,xs=np.where(mask); bx0,by0,bx1,by1=xs.min(),ys.min(),xs.max()+1,ys.max()+1
    im=Image.fromarray(rgba[by0:by1,bx0:bx1])
    im.quantize(colors=6,method=Image.Quantize.FASTOCTREE).save(name+'.png',optimize=True) if False else None
    # palette PNG with transparency
    P=np.where(mask,K,5)[by0:by1,bx0:bx1].astype(np.uint8)
    pi=Image.fromarray(P,'P'); pp=list(pal.flatten())+[0,0,0]; pi.putpalette(pp+[0]*(768-len(pp)))
    pi.info['transparency']=bytes([255]*5+[0]); pi.save(name+'.png',optimize=True,transparency=bytes([255]*5+[0]))
    print(name,bx0,by0,bx1-bx0,by1-by0)
    return [int(bx0),int(by0),int(bx1-bx0),int(by1-by0)]
r=[save('gw',A)]
import json; json.dump({'size':[w,h],'layers':r},open('layers.json','w'))
full=np.zeros((h,w,3),np.uint8)+255; full[A]=pal[K][A]; Image.fromarray(full).save('/tmp/gw_flat.png')
Image.fromarray(full).resize((w//2,h//2)).save('/tmp/gw_flat_s.png')
