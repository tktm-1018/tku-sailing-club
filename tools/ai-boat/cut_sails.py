import bpy, bmesh, numpy as np, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/home/claude/scratch/ai/in.glb')
ob=[o for o in bpy.data.objects if o.type=='MESH'][0]; me=ob.data
img=bpy.data.images['texture_pbr_20250901']; N=img.size[0]
px=np.array(img.pixels[:],dtype=np.float32).reshape(N,N,4)
bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.faces.index_update(); uvl=bm.loops.layers.uv.active
mw=ob.matrix_world; kill=[]
for f in bm.faces:
    c=mw@f.calc_center_median()
    if c.z<=0.115: continue
    crew = -0.22 < c.x < 0.07 and c.z < 0.33
    if not crew: kill.append(f); continue
    u=sum(l[uvl].uv[0] for l in f.loops)/len(f.loops); v=sum(l[uvl].uv[1] for l in f.loops)/len(f.loops)
    r,g,b,_=px[min(int(v*N),N-1),min(int(u*N),N-1)]
    lum=0.2126*r+0.7152*g+0.0722*b; sat=max(r,g,b)-min(r,g,b)
    if c.z>0.19 and lum>0.3 and sat<0.1: kill.append(f)
    elif c.z>0.2 and (c.x>-0.03 or c.x<-0.19): kill.append(f)
print('KILL',len(kill),len(bm.faces))
bmesh.ops.delete(bm,geom=kill,context='FACES'); bm.faces.index_update()
# 小さな浮いた破片を消す
seen=set(); small=[]
for f in bm.faces:
    if f.index in seen: continue
    comp=[]; st=[f]; seen.add(f.index)
    while st:
        g=st.pop(); comp.append(g)
        for e in g.edges:
            for h in e.link_faces:
                if h.index not in seen: seen.add(h.index); st.append(h)
    if len(comp)<150: small+=comp
bm.faces.ensure_lookup_table()
print('SMALL',len(small))
bmesh.ops.delete(bm,geom=small,context='FACES'); bm.to_mesh(me); bm.free()
bpy.ops.export_scene.gltf(filepath='/home/claude/scratch/ai/cut.glb',export_format='GLB')
