import bpy, bmesh, numpy as np
from PIL import Image, ImageDraw, ImageFilter
Image.MAX_IMAGE_PIXELS=None
bpy.ops.wm.open_mainfile(filepath='/home/claude/scratch/tp/v1/dec.blend')
ob=[o for o in bpy.data.objects if o.type=='MESH'][0]; me=ob.data
tex=np.asarray(Image.open('tex0.jpg').convert('RGB'),dtype=np.float32)/255; N=tex.shape[0]
bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-6)
uvl=bm.loops.layers.uv.active
co=np.array([v.co[:] for v in bm.verts])
# beam envelope per x
B=80; xmin,xmax=co[:,0].min(),co[:,0].max()
bins=lambda x: np.clip(((x-xmin)/(xmax-xmin)*B).astype(int),0,B)
low=co[:,2]<0.03; maxy=np.zeros(B+1)
np.maximum.at(maxy,bins(co[low,0]),np.abs(co[low,1]))
CREW=lambda c: -0.045<c.x<0.014 and c.z<0.065
kill=[]
for f in bm.faces:
    c=f.calc_center_median()
    if c.z<=0.0175: continue
    if not CREW(c): kill.append(f); continue
    u=sum(l[uvl].uv[0] for l in f.loops)/len(f.loops); v=sum(l[uvl].uv[1] for l in f.loops)/len(f.loops)
    r,g,b=tex[min(int((1-v)*N),N-1),min(int(u*N),N-1)]
    lum=0.2126*r+0.7152*g+0.0722*b; sat=max(r,g,b)-min(r,g,b)
    if abs(c.y)<0.0055 or c.x>0.014 or (lum>0.55 and sat<0.15 and abs(c.y)<0.012) or (lum>0.6 and sat<0.12) or (b>r+0.06 and lum>0.45): kill.append(f)
print('KILL',len(kill),len(bm.faces))
bmesh.ops.delete(bm,geom=kill,context='FACES')
bm.faces.ensure_lookup_table(); bm.faces.index_update()
seen=set(); small=[]
for f in bm.faces:
    if f.index in seen: continue
    comp=[]; st=[f]; seen.add(f.index)
    while st:
        g=st.pop(); comp.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); st.append(h)
    if len(comp)<300: small+=comp
print('SMALL',len(small))
bmesh.ops.delete(bm,geom=small,context='FACES')
# hull mask in UV space
mask=Image.new('L',(N,N),0); dr=ImageDraw.Draw(mask); cnt=0
for f in bm.faces:
    c=f.calc_center_median()
    if c.z>0.0185: continue
    inside_crew = -0.047<c.x<0.022 and abs(c.y)<maxy[bins(np.array([c.x]))[0]]-0.004 and c.z>0.006
    if inside_crew: continue
    pts=[(l[uvl].uv[0]*N,(1-l[uvl].uv[1])*N) for l in f.loops]
    if max(p[0] for p in pts)-min(p[0] for p in pts)>N/3: continue
    dr.polygon(pts,fill=255); cnt+=1
print('HULL',cnt)
bm.to_mesh(me); bm.free()
core=mask.filter(ImageFilter.MinFilter(9)); mask=mask.filter(ImageFilter.MaxFilter(7)); mask.save('hullmask.png')
# whiten hull except ink strokes (lettering)
L=0.2126*tex[...,0]+0.7152*tex[...,1]+0.0722*tex[...,2]
from PIL import Image as I
Lb=np.asarray(I.fromarray((L*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(18)),dtype=np.float32)/255
ink=(L<Lb*0.62)&(L<0.42)&(np.asarray(core)>128)
m=np.asarray(mask,dtype=np.float32)[...,None]/255
white=np.array([0.965,0.955,0.93]); sumi=np.array([0.08,0.09,0.105])
out=tex*(1-m)+white*m
out=np.where((ink[...,None])&(m>0.5),sumi,out)
I.fromarray((np.clip(out,0,1)*255).astype(np.uint8)).resize((2048,2048),I.LANCZOS).save('boat470.jpg',quality=84,optimize=True)
# decimate further, normalize, export
bpy.context.view_layer.objects.active=ob; ob.select_set(True)
md=ob.modifiers.new('d','DECIMATE'); md.ratio=min(1,60000/len(me.polygons)); bpy.ops.object.modifier_apply(modifier='d')
s=0.74/(xmax-xmin)
for v in me.vertices: v.co=(v.co.x*s, v.co.y*s, v.co.z*s+0.015)
for l in me.uv_layers.active.data: l.uv=(min(max(l.uv[0],0.0),1.0),min(max(l.uv[1],0.0),1.0))
print('FINAL',len(me.polygons))
bpy.ops.export_scene.gltf(filepath='/home/claude/scratch/tp/v1/cut.glb',export_format='GLB')
