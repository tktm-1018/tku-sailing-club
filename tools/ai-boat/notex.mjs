import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, quantize, weld } from '@gltf-transform/functions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[2]);
for (const m of doc.getRoot().listMaterials()) {
  m.setBaseColorTexture(null); m.setNormalTexture(null); m.setMetallicRoughnessTexture(null); m.setName('ai_boat');
}
for (const e of doc.getRoot().listExtensionsUsed()) if (e.extensionName === 'KHR_materials_specular') e.dispose();
await doc.transform(prune({ keepAttributes: true }), weld(), quantize());
await io.write(process.argv[3], doc);
