import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
lbl=np.load('a_lbl.npy')  # crop origin (0,90) of gw.png, size 1200x910
names=['line','navy','mid','pale','cream','paper','gray','wood']
L={n:i for i,n in enumerate(names)}
H,W=lbl.shape
# mode filter to kill speckle
oh=np.stack([(lbl==i).astype(np.float32) for i in range(len(names))])
oh=np.stack([cv2.blur(o,(3,3)) for o in oh]); lbl=oh.argmax(0)
barrier=np.isin(lbl,[L['line'],L['navy'],L['mid']])
barrier=cv2.dilate(barrier.astype(np.uint8),np.ones((3,3),np.uint8))>0
free=~barrier
cc,n=ndi.label(free)
s=1.3333
D=lambda x,y:(int(x*s),int(y*s))  # display->crop coords
seeds=[D(890,10),D(600,5),D(880,400),D(890,600),D(5,150),D(200,20)]
sky=np.zeros_like(free)
for x,y in seeds:
    if cc[y,x]>0: sky|=cc==cc[y,x]
sky=cv2.dilate(sky.astype(np.uint8),np.ones((3,3),np.uint8))>0  # give back the dilation
wave=~sky
# cartouche + signature
for (a,b,c,d) in [(68,0,138,212),(15,80,78,305)]:
    x0,y0=D(a,b);x1,y1=D(c,d);wave[y0:y1,x0:x1]=False
# bottom cut polygon (display coords) -> everything below removed
poly=np.array([D(*p) for p in [(0,345),(300,545),(380,505),(470,463),(905,463),(905,690),(0,690)]],np.int32)
cut=np.zeros((H,W),np.uint8);cv2.fillPoly(cut,[poly],1)
wave&=cut==0
# keep largest component only
cc2,n2=ndi.label(wave); sizes=ndi.sum(wave,cc2,range(1,n2+1)); wave=cc2==(1+int(np.argmax(sizes)))
wave=ndi.binary_fill_holes(wave) & ~(sky & ~ndi.binary_fill_holes(wave))
np.save('wave_mask.npy',wave); np.save('lbl2.npy',lbl)
ys,xs=np.where(wave);print('bbox',xs.min(),ys.min(),xs.max(),ys.max())
vis=np.array(Image.open('a_seg.png').convert('RGB'));vis[~wave]=(255,0,255)
Image.fromarray(vis).resize((900,682)).save('/tmp/mask.jpg')
