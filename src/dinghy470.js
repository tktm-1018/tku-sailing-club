// 一から起こした470級ヨットの立体モデルを読み込み、動かせる部品にまとめる。
// 形は tools/boat3d/build.py（Blender）、サイト用のデータへの詰め方は tools/boat3d/pack.mjs。
// 座標: x = 船首へ, y = 上, z = 右舷へ（m）。原点は船尾の基準点の真下、基準線（船底のいちばん低い所の少し下）の高さ。
// 材質は付けない（確認用ページとトップページで見た目が違うので、呼ぶ側が kind ごとに付ける）。
import {
  Group, Mesh, Vector3, Quaternion, Matrix3, BufferAttribute, CylinderGeometry, TextureLoader, SRGBColorSpace,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// 帆の絵（モデルと同じフォルダに置く）。メインは表と裏で別の絵（番号がどちらからも正しく読める）
export const DINGHY_TEXTURES = { sail_main_s: 'dinghy470-main-s.png', sail_main_p: 'dinghy470-main-p.png', sail_jib: 'dinghy470-jib.png' };

/**
 * 帆の絵を、モデルとは別に（並行して）読む。画像として読むので、制限の厳しい表示環境でも読める。
 * @param {string} modelUrl  モデルの URL（絵は同じフォルダにある）
 * @param {string} variant   '' = 写真のような色, 'print' = 版画の色（墨の縁取りつき。dinghy470-…-print.png）
 * @returns {Promise<object>} 材質の名前 → テクスチャ。読めなかった絵は null（絵なしで描けるようにする）
 */
export function loadDinghyTextures(modelUrl, variant = '', anisotropy = 8) {
  const loader = new TextureLoader(), out = {};
  return Promise.all(Object.entries(DINGHY_TEXTURES).map(([slot, file]) => new Promise((done) => {
    const url = new URL(variant ? file.replace('.png', `-${variant}.png`) : file, modelUrl).href;
    const t = loader.load(url, () => done(), undefined, () => { out[slot] = null; done(); });
    t.flipY = false; t.colorSpace = SRGBColorSpace; t.anisotropy = anisotropy;
    out[slot] = t;
  }))).then(() => out);
}

// 読み込んだままの位置と法線は、部品ごとに縮尺の違う整数で入っている。艇の座標の小数に直して、部品の位置・縮尺は使わない形にする
function bake(mesh) {
  const g = mesh.geometry, p = g.attributes.position, n = g.attributes.normal, v = new Vector3();
  const P = new Float32Array(p.count * 3), N = new Float32Array(p.count * 3), nm = new Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(P, i * 3);
    if (n) v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize().toArray(N, i * 3);
  }
  g.setAttribute('position', new BufferAttribute(P, 3));
  if (n) g.setAttribute('normal', new BufferAttribute(N, 3));
  g.computeBoundingBox(); g.computeBoundingSphere();
  mesh.removeFromParent();
  mesh.position.set(0, 0, 0); mesh.quaternion.identity(); mesh.scale.set(1, 1, 1); mesh.updateMatrix();
}

// 墨の輪郭線（裏返した一回り大きい殻）のための法線。角で殻が割れないよう、同じ位置にある頂点の法線を平均して 'onormal' に入れる
export function outlineNormals(geometry) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, sum = new Map(), key = new Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;   // 0.05mm 刻みで同じ位置とみなす
    let a = sum.get(k);
    if (!a) sum.set(k, a = [0, 0, 0]);
    a[0] += n.getX(i); a[1] += n.getY(i); a[2] += n.getZ(i); key[i] = k;
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const a = sum.get(key[i]), l = Math.hypot(a[0], a[1], a[2]);
    if (l > 1e-6) out.set([a[0] / l, a[1] / l, a[2] / l], i * 3);
    else out.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3);
  }
  geometry.setAttribute('onormal', new BufferAttribute(out, 3));
  return geometry;
}

// 軸のまわりに回す部品の入れ物。中の部品は艇の座標のまま（入れ物の位置のぶんだけ戻して入れる）
function pivotOf(extras) {
  const g = new Group();
  g.position.fromArray(extras.pivot);
  g.userData.axis = new Vector3().fromArray(extras.axis).normalize();
  g.userData.hang = (o) => { o.position.copy(g.position).negate(); g.add(o); return o; };
  g.userData.turn = (angle) => { g.quaternion.setFromAxisAngle(g.userData.axis, angle); };
  return g;
}

/**
 * @param {string} modelUrl  models/dinghy470.model.js の URL（GLB を base64 で1つ書き出す JS モジュール）
 * @returns {Promise<object>} root（艇の全体）, meta, meshes（{ mesh, part, kind, slot }。kind = paint / metal / skin / sail / mask）, pivots, textures(),
 *   setBoom/setRudder/setBoard, setCrew（乗員の人形を見せる・隠す）, flutter
 */
export async function loadDinghy470(modelUrl) {
  // モデルは JS モジュールとして読む（fetch や WebAssembly を使わないので、制限の厳しい表示環境でも読める）
  const { default: b64 } = await import(/* @vite-ignore */ modelUrl);
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bin.buffer, '');
  gltf.scene.updateMatrixWorld(true);

  const parts = {};
  for (const node of gltf.scene.children) {
    const list = [];
    node.traverse((o) => { if (o.isMesh) list.push(o); });
    parts[node.name] = { list, extras: node.userData || {} };
  }
  for (const need of ['Boat', 'Boom', 'Main', 'Jib', 'Rudder', 'Centreboard', 'Mainsheet']) {
    if (!parts[need] || !parts[need].list.length) throw new Error('dinghy470: 部品がありません: ' + need);
  }
  // 材質の名前から、面の種類を決める。skin = 乗員の顔と手（版画の見え方で、肌だけを紙の色に塗るために分けてある）
  const kindOf = (m) => (m.material.name.startsWith('sail_') ? 'sail' : ['metal', 'mask', 'skin'].includes(m.material.name) ? m.material.name : 'paint');
  const meshes = [];
  for (const [part, { list }] of Object.entries(parts)) {
    for (const mesh of list) { bake(mesh); mesh.name = `${part}:${mesh.material.name}`; meshes.push({ mesh, part, kind: kindOf(mesh), slot: mesh.material.name }); }
  }

  const hasCrew = !!(parts.Crew && parts.Crew.list.length);
  const bx = parts.Boat.extras, meta = {
    lee: bx.lee, length: bx.length, waterline: bx.waterline, boomAngle: bx.boomAngle,
    mastFoot: new Vector3().fromArray(bx.mast, 0), mastUp: new Vector3().fromArray(bx.mast, 3), hasCrew,
  };
  const root = new Group();
  root.name = 'Dinghy470';
  parts.Boat.list.forEach((m) => root.add(m));
  // 水よけの見えないふた（kind = 'mask'）: 海や水面の板を船の中に描かないための板。使う側で「色は描かず奥行きだけ書く」材質を付け、
  // 艇のあと・海の前に描く（renderOrder）。使わないなら visible = false にする
  if (parts.Mask) parts.Mask.list.forEach((m) => root.add(m));
  const pivots = {
    boom: pivotOf(parts.Boom.extras), jib: pivotOf(parts.Jib.extras), rudder: pivotOf(parts.Rudder.extras), board: pivotOf(parts.Centreboard.extras),
  };
  parts.Boom.list.forEach(pivots.boom.userData.hang); parts.Main.list.forEach(pivots.boom.userData.hang);
  parts.Jib.list.forEach(pivots.jib.userData.hang);
  parts.Rudder.list.forEach(pivots.rudder.userData.hang);
  parts.Centreboard.list.forEach(pivots.board.userData.hang);
  root.add(pivots.boom, pivots.jib, pivots.rudder, pivots.board);

  // 乗員: スキッパーとクルーの人形と、人形が持つロープ・トラピーズ（Crew）。乗員がいないときだけ見せるロープ（Idle ＝ 風上のトラピーズ、
  // メインシートの手元、ジブシートのクリートのあいだ）と入れかえる
  const crew = new Group(), idle = new Group();
  crew.name = 'Crew'; idle.name = 'Idle';
  if (hasCrew) parts.Crew.list.forEach((m) => crew.add(m));
  if (parts.Idle) parts.Idle.list.forEach((m) => idle.add(m));
  root.add(crew, idle);
  // ティラーのエクステンション: 継ぎ目は舵と一緒に動く。乗員がいないときは、デッキに寝かせた向きのまま舵と一緒に回す。乗員がいるときは
  // スキッパーの手へ向け、握りが手から離れないよう、長さも手までの距離に合わせる（人形の腕は動かないので、伸び縮みする棒として扱う。
  // 舵がまっすぐのときの倍率は 1）
  let ext = null;
  if (parts.Ext && parts.Ext.list.length) {
    const ex = parts.Ext.extras, g = new Group(), inner = new Group();
    const joint = new Vector3().fromArray(ex.joint), rest = new Vector3().fromArray(ex.rest).normalize(), hand = new Vector3().fromArray(ex.hand);
    // 入れ物 g の x 軸を棒の向きにそろえ、g.scale.x を棒の長さの倍率にする。inner はその向きを元へ戻して、部品を艇の座標のまま入れる
    const along = new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), rest);
    g.name = 'Ext';
    inner.quaternion.copy(along).invert();
    parts.Ext.list.forEach((m) => { m.position.copy(joint).negate(); inner.add(m); });
    g.add(inner); root.add(g);
    ext = { g, joint, rest, hand, along, reach: hand.distanceTo(joint) };
  }
  let crewOn = hasCrew;
  const _j = new Vector3(), _e = new Vector3();
  function placeExt() {
    if (!ext) return;
    _j.copy(ext.joint).sub(pivots.rudder.position).applyQuaternion(pivots.rudder.quaternion).add(pivots.rudder.position);
    ext.g.position.copy(_j);
    if (crewOn) {
      const reach = _e.subVectors(ext.hand, _j).length();
      ext.g.quaternion.setFromUnitVectors(ext.rest, _e.divideScalar(reach)).multiply(ext.along);
      ext.g.scale.x = reach / ext.reach;
    } else {
      ext.g.quaternion.copy(pivots.rudder.quaternion).multiply(ext.along);
      ext.g.scale.x = 1;
    }
  }
  /** 乗員の人形を見せる（true）・隠す（false）。人形のないモデルでは何もしない */
  function setCrew(on) {
    crewOn = !!on && hasCrew;
    crew.visible = crewOn; idle.visible = !crewOn;
    placeExt();
  }
  setCrew(crewOn);

  // メインシートのうち、車とブームのあいだを行き来する4本は、ブームが動くと長さと向きが変わる。
  // 書き出した形（止まった姿）は使わず、端と端を結ぶ細い筒を毎回置き直す
  const sx = parts.Mainsheet.extras, still = parts.Mainsheet.list[0], sheet = [];
  {
    const geo = new CylinderGeometry(sx.radius, sx.radius, 1, 6, 1, true).translate(0, 0.5, 0);
    const c = still.geometry.attributes.color, col = new Uint8Array(geo.attributes.position.count * 4);
    for (let i = 0; i < col.length; i += 4) col.set([c.getX(0) * 255, c.getY(0) * 255, c.getZ(0) * 255, 255], i);
    geo.setAttribute('color', new BufferAttribute(col, 4, true));
    const at = meshes.findIndex((e) => e.mesh === still);
    meshes.splice(at, 1);
    for (let k = 0; k < 4; k++) {
      const mesh = new Mesh(geo, still.material);
      mesh.name = `Mainsheet:${k}`;
      sheet.push({ mesh, a: new Vector3().fromArray(sx.parts, k * 6), b: new Vector3().fromArray(sx.parts, k * 6 + 3) });
      meshes.push({ mesh, part: 'Mainsheet', kind: 'paint', slot: 'paint' });
      root.add(mesh);
    }
  }
  const UPV = new Vector3(0, 1, 0), _b = new Vector3(), _d = new Vector3(), _q = new Quaternion();
  let boomAngle = meta.boomAngle;
  /** ブームの開き（rad、0 = 船の中心線、風下へ開くほど大きい）。帆とブームの金具が一緒に回り、メインシートが付いていく */
  function setBoom(angle) {
    boomAngle = angle;
    pivots.boom.userData.turn(meta.lee * (angle - meta.boomAngle));
    _q.copy(pivots.boom.quaternion);
    for (const s of sheet) {
      _b.copy(s.b).sub(pivots.boom.position).applyQuaternion(_q).add(pivots.boom.position);
      _d.subVectors(_b, s.a);
      const len = _d.length();
      s.mesh.position.copy(s.a); s.mesh.scale.set(1, len, 1);
      s.mesh.quaternion.setFromUnitVectors(UPV, _d.divideScalar(len));
    }
  }
  setBoom(boomAngle);

  // 帆のはためき: 帆の面に沿った座標（uv1 = 前の縁からの割合 u, 下の縁からの割合 v）で、後ろの縁ほど大きく波打たせる
  const sails = meshes.filter((e) => e.kind === 'sail').map((e) => {
    const g = e.mesh.geometry, base = g.attributes.position.array.slice(), nrm = g.attributes.normal.array.slice();
    const sign = e.slot === 'sail_main_s' ? -1 : 1;                         // メインの裏の面は法線が逆なので、表と同じ向きへ動かす
    return { g, base, nrm, uv: g.attributes.uv1, sign, phase: e.part === 'Jib' ? 1 : 0, gain: e.part === 'Jib' ? 1.6 : 1 };
  });
  /** @param {number} t 時刻（秒） @param {number} amp メインの後ろの縁の振れ幅（m）。ジブはその1.6倍 */
  function flutter(t, amp) {
    for (const s of sails) {
      const arr = s.g.attributes.position.array;
      for (let i = 0, j = 0; j < arr.length; i++, j += 3) {
        const u = s.uv.getX(i), v = s.uv.getY(i);
        const d = Math.sin((t + s.phase) * 9 + v * 6 + u * 4) * amp * s.gain * u * u * (0.35 + v) * s.sign;
        arr[j] = s.base[j] + s.nrm[j] * d; arr[j + 1] = s.base[j + 1] + s.nrm[j + 1] * d; arr[j + 2] = s.base[j + 2] + s.nrm[j + 2] * d;
      }
      s.g.attributes.position.needsUpdate = true;
    }
  }

  /** 帆の絵を読む（画像として読むので、制限の厳しい表示環境でも読める）。戻り値: 材質の名前 → テクスチャ。onLoad は1枚届くたびに呼ぶ */
  function textures(anisotropy = 8, onLoad) {
    const out = {}, loader = new TextureLoader();
    for (const [slot, file] of Object.entries(DINGHY_TEXTURES)) {
      const t = loader.load(new URL(file, modelUrl).href, () => { if (onLoad) onLoad(slot); });
      t.flipY = false; t.colorSpace = SRGBColorSpace; t.anisotropy = anisotropy;
      out[slot] = t;
    }
    return out;
  }

  return {
    root, meta, meshes, pivots, textures, flutter, setBoom, setCrew,
    getBoom: () => boomAngle,
    getCrew: () => crewOn,
    /** 舵の角度（rad、正 = 舵の後ろの縁が右舷へ）。エクステンションの継ぎ目も一緒に動く */
    setRudder: (a) => { pivots.rudder.userData.turn(-a); placeExt(); },
    /** センターボードを後ろへ跳ね上げる角度（rad、0 = いっぱいに下ろした状態） */
    setBoard: (a) => pivots.board.userData.turn(a),
  };
}
