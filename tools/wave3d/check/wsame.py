# after wsame.js: count the pixels that differ between the two builds, view by view
import json, numpy as np
from PIL import Image
V=json.load(open('/tmp/same/views.json')); tot=0; worst=0
for i,v in enumerate(V):
    a=np.array(Image.open('/tmp/same/a_%d.png'%i).convert('RGB')).astype(int); b=np.array(Image.open('/tmp/same/b_%d.png'%i).convert('RGB')).astype(int)
    d=np.abs(a-b).sum(-1); n=int((d>0).sum()); fg=int((np.abs(a-a[0,0]).sum(-1)>0).sum())
    tot+=n; worst=max(worst,n)
    print('view %s: differing pixels %d of %d (wave covers about %d)%s'%(v,n,d.size,fg,'  max difference %d'%int(d.max()) if n else ''))
    if n: Image.fromarray(np.where((d>0)[...,None],np.array([255,0,0]),a//2+96).astype(np.uint8)).save('/tmp/same/diff_%d.png'%i)
print('views %d | differing pixels in total %d | worst view %d'%(len(V),tot,worst))
