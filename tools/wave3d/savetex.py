# Write the two layer textures as small palette PNGs. Transparent texels keep the colour of the nearest
# opaque texel (alpha 0) so that linear filtering never pulls a dark fringe into the edges.
import numpy as np, os
from PIL import Image
from scipy import ndimage as ndi
from classify import PAL, SRC
OUT='/home/claude/scratch/wave3d/'
def save(Kl,name):
    op=Kl<5
    idx=ndi.distance_transform_edt(~op,return_distances=False,return_indices=True)
    near=Kl[idx[0],idx[1]]
    P=np.where(op,Kl,near+5).astype(np.uint8)
    pi=Image.fromarray(P,'P'); pp=list(PAL.flatten())*2; pi.putpalette(pp+[0]*(768-len(pp)))
    pi.save(OUT+name,optimize=True,transparency=bytes([255]*5+[0]*5))
    print(name,os.path.getsize(OUT+name)//1024,'KB')
save(np.load(OUT+'KF.npy'),'wave-foam.png'); save(np.load(OUT+'KW.npy'),'wave-water.png')
# the original scan on the same canvas, for the overlay check in the viewer
im=Image.open(SRC+'crop0.png').convert('RGB')
cv=Image.new('RGB',(1152,604),(239,221,184)); cv.paste(im.crop((0,17,1148,621)),(4,0))
cv.save(OUT+'wave-scan.jpg',quality=88); print('scan',os.path.getsize(OUT+'wave-scan.jpg')//1024,'KB')
