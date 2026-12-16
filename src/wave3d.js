// 北斎「神奈川沖浪裏」（1831年頃・パブリックドメイン）の大波を、一から起こした立体モデル。
// 構造: 「水の壁」（えぐれた波面と丸い背中）の前に、「泡の殻」（手前へ巻き込むひさし・1本ずつ厚みのある爪）が張り出す。
// 原画は泡の層と水の層の2枚に分けて、正面の決まった視点（uCanon）から各面へ投影してある。
// 頂点はその視点からの視線に沿って奥行きを付けているので、その視点から見ると原画とぴったり重なり、回り込むと立体になる。
// 形のデータは tools/wave3d（Python + Blender の三角形分割）で作る。泡と水の壁は重なる範囲で同じ三角形を共有していて、
// 「泡は壁より必ず手前」が頂点ごとに保証されている（＝三角形の中のどの点でも成り立つ）。
// データは小さく詰めて置いてあり（models/wave3d.model.js）、読み込み時に wave3d-codec.js で元の数値にそのまま戻す。
// 原画を貼る面はどれも、決まった視点からの視線に対する傾きに上限を付けてある（回り込んでも模様の引き伸ばしは最大約1.8倍）。
// 立体は輪郭のところで稜線になって裏へ折れ、泡の殻も水の壁も、それぞれの輪郭で厚みがゼロに閉じる。
// 決まった視点の高さを原画の下端（＝波の足元、海面）に合わせると、足元へ向かう視線がすべて水平になり、立体の底が水平な平面になる。
import {
  Group, Mesh, ShaderMaterial, BufferGeometry, BufferAttribute, TextureLoader, SRGBColorSpace, DoubleSide,
  LinearFilter, LinearMipmapLinearFilter, NearestFilter, Vector3, Sphere, DataTexture, RGFormat, UnsignedByteType,
} from 'three';

import { unpackWave } from './wave3d-codec.js';

const CX = 1152, PAL = { line: '#172440', navy: '#1e3a64', mid: '#2f6596', pale: '#a9c6d3', cream: '#f6f1e0' };

function bytes(b64) {
  const s = atob(b64), u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}

export async function makeGreatWave3D({ modelUrl, base = document.baseURI, canon } = {}) {
  const url = modelUrl || new URL('models/wave3d.model.js', base).href;
  // 模様の2枚（泡の層・水の層）は形のデータと並行して読み、両方そろってから返す。
  // 模様がまだ無いあいだは全部が透明で何も描かれないので、途中の状態を画面に出さないため
  const loader = new TextureLoader();
  const load = async (name) => {
    const t = await loader.loadAsync(new URL(name, base).href);
    t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
    return t;
  };
  const texP = Promise.all([load('media/ukiyoe/wave-foam.png'), load('media/ukiyoe/wave-water.png')]);
  texP.catch(() => {});                                  // 失敗は下の await で受ける（ここでは未処理の拒否にしないだけ）
  const { default: model } = await import(/* @vite-ignore */ url);
  const { meta, b64 } = model, D = unpackWave(bytes(b64), meta);
  const [W, H] = meta.size, PPU = meta.ppu, BASEY = meta.baseY, ZS = meta.zs;
  const [tFoam, tWater] = await texP;
  // 背中の模様用の小さな地図（原画の1/8）: R = 丸みの始まりの線から内側へ何px入ったか（縁の上では負）、G = 波の峰からの距離
  const BK = meta.back, tBack = new DataTexture(D.map, BK.w, BK.h, RGFormat, UnsignedByteType);
  tBack.magFilter = tBack.minFilter = LinearFilter; tBack.generateMipmaps = false; tBack.needsUpdate = true;
  const uniforms = {
    tFoam: { value: tFoam }, tWater: { value: tWater }, tBack: { value: tBack },
    uTime: { value: 0 }, uMove: { value: 1 }, uGrain: { value: 1 }, uIdent: { value: 1 },
    uCanon: { value: new Vector3(...(canon || meta.canon || [0, 0, 46])) },      // 省略時は、形を作ったときの視点
  };

  // 骨組みの動き（テクスチャpx上の変位 d と奥行きの変化）。uMove=0 のとき変位はゼロで、原画そのままの形になる
  // live = true のときだけ、実写風の材質（live3d.js）が使う法線と位置を足す。版画風の材質が使う live = false では、中身は元のまま
  const VERT = (kind, live = false) => `
    uniform float uTime, uMove;
    uniform vec3 uCanon;
    attribute float aZ, aZ2;
    ${kind === 'under' ? 'attribute float aUD; varying float vUD;' : ''}
    ${kind === 'back' ? 'attribute float aS; varying float vS; varying vec3 vPs;' : ''}
    varying float vGap, vOff;
    varying vec3 vTk;${live ? `
    attribute vec3 aN; varying vec3 vN, vW;` : ''}
    vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
    void main() {
      vec2 t = position.xy / ${meta.xyScale}.0;                 // テクスチャ上の位置（px、左上原点）
      float z = aZ / ${ZS}.0;
      vGap = abs(aZ - aZ2) / ${ZS}.0;                           // 対になる面（表と裏）との奥行きの差。薄い所ほど小さい
      // 模様の位置は「決まった視点から原画へ投影した位置」。三角形が奥行き方向に傾いていても模様が1/10画素もずれないよう、
      // 同次座標（t*k, k）で渡して画素ごとに割り戻す（静止時の形で決めるので、動いても模様は面に張り付いたまま）
      float k0 = 1.0 - z / uCanon.z;
      vTk = vec3(t * k0, k0);
      float T = uTime, ph = T * 0.9, surge = sin(ph), cph = sin(ph - 0.6);
      float hgt = 1.0 - smoothstep(150.0, 1400.0, t.y);
      vec2 d = vec2(0.0);
      // 1. 波全体が持ち上がり、前へせり出す
      d.y -= hgt * hgt * 55.0 * surge;
      d.x += hgt * 60.0 * surge;
      // 2. 波頭の巻き込み：空洞の中心のまわりに回る
      vec2 C = vec2(1712.0, 840.0), r = t - C;
      float dist = length(r);
      float wc = smoothstep(1252.0, 1702.0, t.x) * (1.0 - smoothstep(700.0, 1150.0, t.y));
      float curl = wc * smoothstep(60.0, 600.0, dist);
      d += rot(r, curl * 0.13 * cph) - r;
      // 3. 波の背を駆け上がる流れ
      d.y += hgt * (1.0 - wc) * 12.0 * sin(t.x * 0.012 + t.y * 0.004 - T * 3.0);
      // 4. 爪の先のふるえ
      float fin = wc * smoothstep(250.0, 700.0, dist);
      d += fin * 14.0 * vec2(sin(t.y * 0.05 + T * 4.0), cos(t.x * 0.045 + T * 3.3));
      // 5. 手前の泡の上下
      float wf = (1.0 - smoothstep(632.0, 1012.0, t.x)) * smoothstep(650.0, 1000.0, t.y) * (1.0 - smoothstep(1040.0, 1190.0, t.y));
      d.y += wf * 14.0 * sin(T * 1.3 + t.x * 0.01);
      vec2 tp = t + d * uMove;
      // 奥行き：ひさしと爪はうねりに合わせて手前へ出入りし、爪先は細かく前後する
      float zz = z * (1.0 + uMove * 0.10 * wc * cph) + uMove * (curl * 0.7 * cph + hgt * 0.35 * surge + fin * 0.22 * sin(t.x * 0.03 + T * 3.7));
      vec3 p0 = vec3((tp.x - ${CX}.0) / ${PPU}, (${BASEY}.0 - tp.y) / ${PPU}, 0.0);
      vec3 p = uCanon + (1.0 - zz / uCanon.z) * (p0 - uCanon);  // 決まった視点からの視線に沿って奥行きを付ける
      ${kind === 'under' ? 'vUD = aUD * 0.5;' : ''}
      ${kind === 'back' ? `vS = aS / 16.0; vPs = uCanon + k0 * (vec3((t.x - ${CX}.0) / ${PPU}, (${BASEY}.0 - t.y) / ${PPU}, 0.0) - uCanon);   // 静止時の立体上の位置` : ''}
      // いまのカメラからの視線が「決まった視点」からの視線とどれだけ違うか（0 = 同じ向き）。
      // 裏向きの面（泡の裏・壁の背中）は、正面付近から見ているあいだだけ原画の色そのものにしておくために使う
      vec3 Pw = (modelMatrix * vec4(p, 1.0)).xyz, Cw = (modelMatrix * vec4(uCanon, 1.0)).xyz;
      vOff = 1.0 - dot(normalize(Pw - cameraPosition), normalize(Pw - Cw));
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);${live ? `
      vN = normalize(mat3(modelMatrix) * aN); vW = Pw;` : ''}
    }`;
  const FRAG_HEAD = `
    uniform sampler2D tFoam, tWater, tBack;
    uniform float uTime, uMove, uGrain, uIdent;
    uniform vec3 uCanon;
    varying vec3 vTk;
    varying float vGap, vOff;
    vec2 vUv;
    const vec3 LINE = vec3(0.0903, 0.1412, 0.2510), NAVY = vec3(0.1176, 0.2275, 0.3922), MID = vec3(0.1843, 0.3961, 0.5882), PALE = vec3(0.6627, 0.7765, 0.8275), CREAM = vec3(0.9647, 0.9451, 0.8784);
    float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
    // 版木の線の揺らぎ（1秒に8コマ）。止めているときはゼロ
    vec2 boil() {
      float ts = floor(uTime * 8.0);
      vec2 q = vUv * vec2(23.0, 12.1);
      float w = 0.35 + smoothstep(0.6, 0.92, vUv.x) * smoothstep(0.4, 0.8, vUv.y) * 1.2;
      vec2 n = vec2(sin(q.y * 9.0 + ts * 1.7) + sin(q.x * 13.0 - ts * 2.3), cos(q.x * 8.0 + ts * 1.3) + sin(q.y * 11.0 + ts * 2.9));
      return n * w * vec2(0.00062, 0.0012) * uMove;
    }
    // 裏向きの面の色の出し方: 視線が決まった視点の向きから約5度以内なら 0（＝原画の色そのもの）、20度で 1（＝その面の本来の色）。
    // 裏向きの面は正面からは本来どこにも見えないので見た目は変わらない。輪郭で表と裏がごくわずかに入れ替わって描かれても
    // 色が1画素も変わらないための保険（uIdent=0 で切れる。検査ではこれを切った状態でも一致を確かめる）
    float away() { return max(1.0 - uIdent, smoothstep(0.004, 0.06, vOff)); }
    vec3 finish(vec3 c) { return c * (1.0 + uGrain * (0.07 * grain(floor(gl_FragCoord.xy / 2.0)) - 0.05)); }`;
  const mk = (kind, body, side = DoubleSide) => new ShaderMaterial({
    side, uniforms, vertexShader: VERT(kind),
    fragmentShader: `${FRAG_HEAD}
      ${kind === 'under' ? 'varying float vUD;' : ''}
      ${kind === 'back' ? 'varying float vS; varying vec3 vPs;' : ''}
      void main() {
        vec2 tpx = vTk.xy / vTk.z;
        vUv = vec2(tpx.x / ${W}.0, 1.0 - tpx.y / ${H}.0);
        ${body}
        gl_FragColor = vec4(finish(col), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const matFoamOut = mk('outer', `
    vec4 c = texture2D(tFoam, vUv + boil());
    if (c.a < 0.5) discard;
    vec3 col = c.rgb;`);
  // 泡の殻の裏側: 表の模様を少し水色に寄せた色。ひさしの裏（後ろに水の壁がある所）は、縁から少し入った所から奥が水の面になり、
  // その境目は泡の縁らしく波打たせて墨の線を1本入れる。殻がごく薄い縁は表とまったく同じ色（縁で表裏が入れ替わって見えても色が変わらない）
  const matFoamUnder = mk('under', `
    vec4 c = texture2D(tFoam, vUv + boil());
    if (c.a < 0.5) discard;
    vec4 wv = texture2D(tWater, vUv);
    vec2 t = vec2(vUv.x * ${W}.0, (1.0 - vUv.y) * ${H}.0);
    float aa = max(fwidth(vUD), 0.3), hasWall = step(0.5, wv.a);
    float e = 17.0 + 11.0 * abs(sin(t.y * 0.047 + 1.9 * sin(t.x * 0.013))) + 3.0 * sin(t.x * 0.071);
    vec3 col = mix(c.rgb, lin(PALE), 0.3);
    col = mix(col, mix(wv.rgb, lin(LINE), 0.25), smoothstep(e - aa, e + aa, vUD) * hasWall);
    col = mix(col, lin(LINE), (1.0 - smoothstep(1.4 - aa, 1.4 + aa, abs(vUD - e))) * hasWall);
    col = mix(c.rgb, col, smoothstep(0.04, 0.12, vGap) * away());`);
  const matWallFront = mk('front', `
    vec4 c = texture2D(tWater, vUv + boil());
    if (c.a < 0.5) discard;
    vec3 col = c.rgb;`);
  // 波の背中（原画には描かれていない側）: 藍の地に、波の峰と平行に流れる縹の帯・水色の細い筋・白い粒。峰には泡が爪の形でかぶさり、
  // 稜線（壁がごく薄い所）には墨の輪郭線が1本通る
  const matWallBack = mk('back', `
    vec4 wv = texture2D(tWater, vUv);
    if (wv.a < 0.5) discard;
    vec4 fo = texture2D(tFoam, vUv);
    vec3 printCol = mix(wv.rgb, fo.rgb, step(0.5, fo.a));
    vec2 t = vec2(vUv.x * ${W}.0, (1.0 - vUv.y) * ${H}.0);
    float s = vS, x = t.x - 0.35 * t.y;
    float aa = max(fwidth(s), 0.75);
    vec3 col = lin(NAVY);
    // 輪郭に沿う薄い縁（原画のギザギザをそのまま受ける所）は模様なしの藍。帯・筋・粒は、その内側のなめらかな丸みの上だけに描く
    float uu = texture2D(tBack, vUv).r * ${BK.uRange}.0 + (${BK.uMin}.0), au = clamp(fwidth(uu), 0.5, 2.0);
    float onDome = smoothstep(1.0 - au, 1.0 + au, uu);
    float p = s / 150.0 + 0.22 * sin(x * 0.0042 + 1.0), f = fract(p), k = floor(p);
    float wd = 0.15 * (0.55 + 0.45 * sin(x * 0.0061 + k * 2.1)) * smoothstep(0.2, 0.7, p);
    col = mix(col, lin(MID), (1.0 - smoothstep(wd - aa / 150.0, wd + aa / 150.0, abs(f - 0.5))) * onDome);
    col = mix(col, lin(PALE), (1.0 - smoothstep(0.012, 0.012 + aa / 150.0, abs(f - 0.9))) * step(0.5, sin(x * 0.0033 + k * 1.3) + 0.6) * onDome);
    // 白い粒: 立体の中に小さな球を散らしておき、背中の面がそれを切った所が粒になる。面がどちらを向いていても丸く、引き伸ばされない
    vec3 q = vPs; q.xz = mat2(0.8, 0.6, -0.6, 0.8) * q.xz; q.yz = mat2(0.8, -0.6, 0.6, 0.8) * q.yz; q /= 0.62;   // 升目を傾けて、粒の並びが面に揃わないようにする
    vec3 ci = floor(q), cf = fract(q);
    float h1 = grain(ci.xy + 31.7 * ci.z), h2 = grain(ci.yz + 17.3 * ci.x + 4.1), h3 = grain(ci.zx + 9.1 * ci.y + 8.3), h4 = grain(ci.xy * 1.7 + 5.9 * ci.z + 2.2);
    vec3 c0 = 0.3 + 0.4 * vec3(h2, h3, h4), dq = (cf - c0) * 0.62;         // 球の中心（升目の中）と、中心からこの点まで
    float rr = 5.0 + 5.0 * h1, ru = rr / ${PPU};                            // 球の半径（原画の画素／立体の単位）
    // 粒を描くかどうかは球ごとに決める（1つの粒が途中で切れない）: 球の中心が原画のどこに当たるかを求め、地図をそこで読む。
    // 粒の全体が丸みの上にあるもの、つまり縁からも、峰にかぶさる泡からも、足元からも球の半径より離れているものだけを描く
    vec3 cm = (ci + c0) * 0.62; cm.yz = mat2(0.8, 0.6, -0.6, 0.8) * cm.yz; cm.xz = mat2(0.8, -0.6, 0.6, 0.8) * cm.xz;   // 升目の傾きを戻す
    vec2 pc = uCanon.xy + (cm.xy - uCanon.xy) * (uCanon.z / (uCanon.z - cm.z));
    vec2 bc = texture2D(tBack, vec2((pc.x * ${PPU} + ${CX}.0) / ${W}.0, 1.0 - (${BASEY}.0 - pc.y * ${PPU}) / ${H}.0)).rg;
    float keep = step(0.2, fract(h1 * 7.31 + h3))
      * step(ru + 0.02, length(vec2((bc.r * ${BK.uRange}.0 + (${BK.uMin}.0)) / ${PPU}, -cm.z - ${BK.lip.toFixed(4)})))
      * step(170.0 + rr, length(vec2(bc.g * 255.0, -0.5 * cm.z * ${PPU})))
      * step(ru + 0.02, cm.y);
    // 粒の形: いま描いている三角形の平面が球を切る円。球をかすめるだけの浅い切り口は小さな円になり、1.6px ぶん縮めてあるので
    // 点のようなかけらは残らず消える。縁のぼかし幅は原画の線と同じ（拡大しても粒だけがにじんだり、逆に硬くなったりしない）
    vec3 nq = cross(dFdx(q), dFdy(q));
    float nl = length(nq), hh = nl > 1e-12 ? dot(dq, nq) / nl : 0.0;
    float rho = sqrt(max(dot(dq, dq) - hh * hh, 0.0)) * ${PPU};
    float rc = sqrt(max(rr * rr - hh * hh * ${(PPU * PPU).toFixed(3)}, 0.0)) - 1.6;
    float ad = clamp(0.7 * max(length(dFdx(vPs)), length(dFdy(vPs))) * ${PPU}, 0.75, 2.0);
    col = mix(col, lin(CREAM), (1.0 - smoothstep(rc - ad, rc + ad, rho)) * step(1.2, rc) * keep * onDome);
    // 峰にかぶさる泡: 下の縁が丸い爪の並びになった白い帯。縁の内側に水色の影が点々と入り、外側を墨の線が縁取る
    float u = fract(x * 0.0086 + 0.27 * sin(x * 0.0071)), claw = pow(sin(3.14159 * pow(u, 0.55)), 1.3);   // 片側へなびく爪の形
    // 泡は峰の左端（左肩のいちばん上）へ向かって細くなり、そこで終わる。その下の左端は峰ではなく、原画が波を切っている所なので泡を回り込ませない
    float capK = smoothstep(${BK.xs - 12}.0, ${BK.xs + 150}.0, t.x);
    float edge = (60.0 + 44.0 * claw + 6.0 * sin(x * 0.09)) * capK;
    float capOn = smoothstep(0.0, 0.06, capK);
    col = mix(col, lin(LINE), (1.0 - smoothstep(edge + 4.0 - aa, edge + 4.0 + aa, s)) * capOn);
    col = mix(col, lin(CREAM), (1.0 - smoothstep(edge - aa, edge + aa, s)) * capOn);
    float sh = (1.0 - smoothstep(8.0 - aa, 8.0 + aa, abs(s - edge + 21.0))) * step(0.15, sin(x * 0.0135 + 0.6) + 0.45 * sin(x * 0.041)) * smoothstep(0.45, 0.7, capK);
    col = mix(col, lin(PALE), sh);
    float ag = max(fwidth(vGap), 0.004);
    col = mix(col, lin(LINE), 1.0 - smoothstep(0.075 - ag, 0.075 + ag, vGap));
    col = mix(printCol, col, away());`);
  const matCap = new ShaderMaterial({
    side: DoubleSide, uniforms,
    vertexShader: `uniform vec3 uCanon; void main() {
      vec3 p0 = vec3((position.x - ${CX}.0) / ${PPU}, (${BASEY}.0 - position.y) / ${PPU}, 0.0);
      vec3 p = uCanon + (1.0 - position.z / uCanon.z) * (p0 - uCanon);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `void main() { gl_FragColor = vec4(pow(vec3(0.0903, 0.1412, 0.2510), vec3(2.2)), 1.0);
      #include <colorspace_fragment>
    }`,
  });

  const g = new Group();
  const bound = new Sphere(new Vector3(0, BASEY / PPU / 2, 0), 24);
  // 頂点は泡と壁で共通の1組。面ごとに違うのは、どの三角形を使うか（泡用・壁用の番号）と、どの奥行きを表・裏に使うかだけ
  const at = (a, n = 1) => new BufferAttribute(a, n);
  const aXY = at(D.xy, 2), aZo = at(D.zo), aZu = at(D.zu), aZf = at(D.zf), aZb = at(D.zb), iF = at(D.idxF), iW = at(D.idxW);
  const part = (index, z, z2, mat, name, extra) => {
    const geo = new BufferGeometry();
    geo.setAttribute('position', aXY);
    geo.setAttribute('aZ', z);
    geo.setAttribute('aZ2', z2);
    if (name) geo.setAttribute(name, extra);
    geo.setIndex(index);
    geo.boundingSphere = bound;
    const m = new Mesh(geo, mat); m.frustumCulled = false; g.add(m); return m;
  };
  const parts = {
    back: part(iW, aZb, aZf, matWallBack, 'aS', at(D.s)),
    front: part(iW, aZf, aZb, matWallFront),
    under: part(iF, aZu, aZo, matFoamUnder, 'aUD', at(D.ud)),
    outer: part(iF, aZo, aZu, matFoamOut),
  };
  {
    const geo = new BufferGeometry();
    geo.setAttribute('position', at(D.capPos, 3));
    geo.setIndex(at(D.capIdx));
    geo.boundingSphere = bound;
    const m = new Mesh(geo, matCap); m.frustumCulled = false; g.add(m); parts.cap = m;
  }
  g.userData = {
    uniforms, size: [W / PPU, BASEY / PPU], meta,
    textures: [tFoam, tWater, tBack],
    // 実写風の材質（live3d.js）が同じ形・同じ動きを使うための入口: 面ごとのメッシュ、頂点シェーダー、形のデータ
    live: { parts, VERT, D },
    // 確認用: 補間なし・粒なし・動きなしにして、原画の画素と1対1で比べられるようにする
    exact(on) {
      for (const t of [tFoam, tWater]) { t.magFilter = on ? NearestFilter : LinearFilter; t.minFilter = on ? NearestFilter : LinearMipmapLinearFilter; t.needsUpdate = true; }
      uniforms.uGrain.value = on ? 0 : 1;
    },
    update(time, reduce) { uniforms.uTime.value = time; if (reduce) uniforms.uMove.value = 0; },
  };
  return g;
}
