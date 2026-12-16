# Blender: constrained Delaunay triangulation of the prepared point sets
import sys, numpy as np, time
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
OUT='/home/claude/scratch/wave3d/'
names=sys.argv[sys.argv.index('--')+1:]
for name in names:
    P=np.load(OUT+name+'_pts.npy'); E=np.load(OUT+name+'_edges.npy')
    t=time.time()
    v,e,f,ov,oe,of=delaunay_2d_cdt([Vector((float(x),float(y))) for x,y in P],[tuple(int(i) for i in ed) for ed in E],[],0,1e-5,False)
    V=np.array([(p.x,p.y) for p in v],np.float64); F=np.array([tuple(x) for x in f if len(x)==3],np.int32)
    np.save(OUT+name+'_v.npy',V); np.save(OUT+name+'_f.npy',F)
    print('CDT',name,'in',len(P),'out verts',len(V),'tris',len(F),'%.1fs'%(time.time()-t))
