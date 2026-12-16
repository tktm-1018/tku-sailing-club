# Slope-limited envelopes of a height field.
#   lower_env(f, L): the largest field g <= f whose rise never exceeds L per pixel in any direction
#                    (g(x) = min over y of f(y) + L*|x-y|; steps become ramps that start at the low side).
#   upper_env(f, L): the smallest such field above f.
# Distances are measured along 16 directions (error below 3 %). cost_scale can vary over the image (metric of the view rays).
import numpy as np
DIRS=[(1,0),(0,1),(1,1),(1,-1),(2,1),(1,2),(2,-1),(1,-2)]
DIRS=DIRS+[(-a,-b) for a,b in DIRS]
def lower_env(f,L,cost_scale=None,max_rounds=6,tol=2e-5,verbose=False):
    g=np.array(f,dtype=np.float32,copy=True); h,w=g.shape
    scales=[1]
    while scales[-1]*2<max(h,w): scales.append(scales[-1]*2)
    cs=None if cost_scale is None else np.broadcast_to(np.asarray(cost_scale,np.float32),g.shape)
    for r in range(max_rounds):
        before=g.copy()
        for k in scales+scales[::-1]:
            for dx,dy in DIRS:
                sx,sy=k*dx,k*dy
                if abs(sx)>=w or abs(sy)>=h: continue
                c=np.float32(L*k*np.hypot(dx,dy))
                # destination (y,x) takes the value at (y+sy,x+sx) plus the cost of the step
                yd=slice(max(0,-sy),h-max(0,sy)); ys=slice(max(0,sy),h-max(0,-sy))
                xd=slice(max(0,-sx),w-max(0,sx)); xs=slice(max(0,sx),w-max(0,-sx))
                src=g[ys,xs]+(c if cs is None else c*cs[yd,xd])
                np.minimum(g[yd,xd],src,out=g[yd,xd])
        ch=float(np.max(before-g))
        if verbose: print('  round',r,'max change %.5f'%ch)
        if ch<tol: break
    return g
def upper_env(f,L,**kw): return -lower_env(-np.asarray(f,np.float32),L,**kw)
if __name__=='__main__':
    import time
    # test: single low point in a high plateau -> cone; exact answer known
    h,w=600,900; f=np.full((h,w),10.0,np.float32); f[300,450]=0.0; f[100,100]=2.0
    t=time.time(); g=lower_env(f,0.02,verbose=True); print('time %.2fs'%(time.time()-t))
    yy,xx=np.mgrid[0:h,0:w]
    ex=np.minimum(10.0,np.minimum(0.02*np.hypot(xx-450,yy-300),2.0+0.02*np.hypot(xx-100,yy-100)))
    print('max over-estimate %.4f (%.2f%% of the cone), max under-estimate %.5f'%(float((g-ex).max()),100*float(((g-ex)/np.maximum(ex,1e-3)).max()),float((ex-g).max())))
    gy,gx=np.gradient(g); print('max slope / L = %.3f'%(float(np.hypot(gx,gy).max())/0.02))
