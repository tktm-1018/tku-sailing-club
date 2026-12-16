// 470級ヨットの立体モデル（build.py が書き出した GLB）を、サイトで読む形に詰める。
// 実行: NODE_PATH=<node_modules> node tools/boat3d/pack.mjs <入力.glb> <出力.model.js>
//   ・帆のほかの面は、材質の色を頂点の色へ移し、材質を「塗装 paint」「金属 metal」「肌 skin」の3つにまとめる（描く回数を減らす）。
//     肌（乗員の顔と手）を分けるのは、版画の見え方で肌だけを紙の色に塗るため
//   ・位置は16ビット、法線と色は8ビット、帆の絵の座標は12ビットに丸める（位置の丸めは約0.1mm）
//   ・絵（帆の PNG）は入れない。回す中心・軸・メインシートの端は、部品の extras に入っている
//   ・材質 mask の板（水よけの見えないふた）は、そのまま通す
//   ・出力は base64 の文字列を1つ書き出す JS モジュール（src/hero3d.js の loadModel と同じ形）
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// gltf-transform（core / extensions / functions）は NODE_PATH の node_modules から読む（このリポジトリには package.json を置いていない）
const require = createRequire(import.meta.url);
const { NodeIO, VertexLayout } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { join, prune, quantize, weld } = require('@gltf-transform/functions');

const [src, out] = process.argv.slice(2);
if (!src || !out) { console.error('使い方: node pack.mjs <入力.glb> <出力.model.js>'); process.exit(1); }
const METAL = new Set(['alu', 'steel']);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setVertexLayout(VertexLayout.SEPARATE);
const doc = await io.read(src);
const root = doc.getRoot(), buffer = root.listBuffers()[0];

const paint = doc.createMaterial('paint').setRoughnessFactor(0.5).setMetallicFactor(0).setDoubleSided(false);
const metal = doc.createMaterial('metal').setRoughnessFactor(0.35).setMetallicFactor(1).setDoubleSided(false);
const skin = doc.createMaterial('skin').setRoughnessFactor(0.7).setMetallicFactor(0).setDoubleSided(false);
const before = { prims: 0, verts: 0, tris: 0 }, colours = {};
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(), name = mat.getName(), n = prim.getAttribute('POSITION').getCount();
    before.prims++; before.verts += n; before.tris += prim.getIndices().getCount() / 3;
    if (name.startsWith('sail_')) { mat.setBaseColorFactor([1, 1, 1, 1]); continue; }   // 帆の色は絵が決める
    if (name === 'mask') { prim.setAttribute('NORMAL', null); continue; }                // 水よけの見えないふた（奥行きだけを書く板。色も法線も要らない）
    const c = mat.getBaseColorFactor().map((v) => Math.round(Math.min(Math.max(v, 0), 1) * 255));   // リニアの色を8ビットに
    colours[name] = c.slice(0, 3);
    const arr = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) arr.set([c[0], c[1], c[2], 255], i * 4);
    prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setNormalized(true).setArray(arr).setBuffer(buffer));
    prim.setMaterial(METAL.has(name) ? metal : name === 'skin' ? skin : paint);
  }
}
await doc.transform(
  join({ keepMeshes: true, keepNamed: true }),
  weld(),
  prune({ keepAttributes: true, keepLeaves: true }),
  quantize({ quantizePosition: 16, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8, quantizationVolume: 'mesh' }),
);
root.listAccessors().forEach((a, i) => a.setName(''));
const glb = await io.writeBinary(doc);
writeFileSync(out, `export default "${Buffer.from(glb).toString('base64')}";\n`);

// 書いたものを読み戻して数える（詰める前と三角形の数が同じこと、部品と extras が残っていること）
const mod = readFileSync(out, 'utf8'), b64 = mod.slice(mod.indexOf('"') + 1, mod.lastIndexOf('"'));
const back = await new NodeIO().registerExtensions(ALL_EXTENSIONS).readBinary(new Uint8Array(Buffer.from(b64, 'base64')));
const after = { prims: 0, verts: 0, tris: 0 };
for (const node of back.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const parts = mesh.listPrimitives().map((p) => {
    after.prims++; after.verts += p.getAttribute('POSITION').getCount(); after.tris += p.getIndices().getCount() / 3;
    return `${p.getMaterial().getName()} ${p.getAttribute('POSITION').getCount()}頂点/${p.getIndices().getCount() / 3}三角形 [${p.listSemantics().join(' ')}]`;
  });
  console.log(`${node.getName().padEnd(12)} ${parts.join(' ｜ ')}  extras: ${Object.keys(node.getExtras()).join(',') || 'なし'}`);
}
console.log('色（リニア8ビット）', JSON.stringify(colours));
console.log(`詰める前: 部分 ${before.prims} 頂点 ${before.verts} 三角形 ${before.tris}`);
console.log(`詰めた後: 部分 ${after.prims} 頂点 ${after.verts} 三角形 ${after.tris}  GLB ${glb.byteLength} バイト  モジュール ${mod.length} 文字`);
if (after.tris !== before.tris) { console.error('三角形の数が変わりました'); process.exit(1); }
