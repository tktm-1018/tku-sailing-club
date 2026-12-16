import bpy, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath='/home/claude/scratch/tp/v1/model.glb')
for im in bpy.data.images: print('IMG', im.name, im.size[:])
obs=[o for o in bpy.data.objects if o.type=='MESH']
print('OBS',[(o.name,len(o.data.polygons)) for o in obs])
ob=obs[0]; bpy.context.view_layer.objects.active=ob; ob.select_set(True)
m=ob.modifiers.new('d','DECIMATE'); m.ratio=180000/len(ob.data.polygons)
bpy.ops.object.modifier_apply(modifier='d')
bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
co=np.array([v.co[:] for v in ob.data.vertices]); print('N',len(ob.data.polygons),co.min(0),co.max(0))
for ax in range(3): print(ax,np.histogram(co[:,ax],bins=12)[0])
for mat in bpy.data.materials: print('MAT',mat.name)
bpy.ops.wm.save_as_mainfile(filepath='/home/claude/scratch/tp/v1/dec.blend')
