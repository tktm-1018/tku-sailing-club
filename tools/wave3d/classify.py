# shared: 5-colour classification of the whole crop.
# Inputs in SRC: lbl2.npy and wave_mask.npy are the arrays 'lbl2' and 'wave_mask' of tools/wave3d/src/labels.npz,
# crop0.png is tools/wave3d/src/crop0.png.
# The labels came from the old flat-wave scripts (tools/ukiyoe-wave: seg.py -> cut.py -> cut2.py), which were removed
# after commit 7e69bc5 and stay in the git history; the rules below are the same as in its tex.py.
import numpy as np, cv2
from PIL import Image
from scipy import ndimage as ndi
SRC='/home/claude/scratch/hokusai/'
PAL=np.array([[0x17,0x24,0x40],[0x1e,0x3a,0x64],[0x2f,0x65,0x96],[0xa9,0xc6,0xd3],[0xf6,0xf1,0xe0]],np.uint8)
def classify():
    lbl=np.load(SRC+'lbl2.npy')
    m={0:0,1:1,2:2,3:3,4:4,5:4,6:3,7:4}
    k=np.vectorize(m.get)(lbl)
    im=np.array(Image.open(SRC+'crop0.png').convert('RGB'))
    hsv=cv2.cvtColor(cv2.GaussianBlur(im,(3,3),0),cv2.COLOR_RGB2HSV_FULL).astype(np.float32)/255
    h_,s_,v_=hsv[...,0],hsv[...,1],hsv[...,2]
    light=np.isin(lbl,[3,4,5,6,7])
    paleish=(h_>0.3)&(h_<0.62)&(v_>0.58)&(v_<0.93)&(s_>0.06)
    k[light&paleish]=3
    k[(lbl==6)&(v_<0.55)]=0
    k[light&~paleish&(v_>0.55)]=4
    lab=k.copy()
    for i in range(5):
        cc,n=ndi.label(k==i); sz=ndi.sum(k==i,cc,range(1,n+1))
        small=np.isin(cc,1+np.where(sz<(10 if i!=0 else 6))[0]); lab[small]=-1
    idx=ndi.distance_transform_edt(lab<0,return_distances=False,return_indices=True)
    k=lab[idx[0],idx[1]]
    return k.astype(np.uint8), im, lbl
if __name__=='__main__':
    k,im,lbl=classify(); np.save(SRC+'k5.npy',k)
    x0,y0,x1,y1=0,330,340,640
    a=im[y0:y1,x0:x1]; b=PAL[k[y0:y1,x0:x1]]
    # wood/paper classes shown in orange to see the boat
    b=b.copy(); b[np.isin(lbl[y0:y1,x0:x1],[5,7])]=(230,150,60); b[lbl[y0:y1,x0:x1]==6]=(150,150,150)
    out=np.concatenate([a,b],1)
    Image.fromarray(out).resize((out.shape[1]*2,out.shape[0]*2),Image.NEAREST).save('/tmp/left_cls.png')
    print(out.shape)
