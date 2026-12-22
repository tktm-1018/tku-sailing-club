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

// ---- 動きの拍子: 「溜めて、一気に振り抜き、余韻を残して戻る」を P 秒ごとに繰り返す（剣の一振りのような拍子）。
// at = 振り抜きが始まる時刻（周期の中で）、strike = 振り抜きにかける秒、wind = 次の振り抜きの前の溜めの秒 ----
export const BEAT = { P: 4.1, at: 1.9, strike: 0.26, wind: 1.0 };
const sstep = (a, b, x) => { const k = Math.min(Math.max((x - a) / (b - a), 0), 1); return k * k * (3 - 2 * k); };
// 振り抜きの形: 溜め（-back）から strike 秒で行き過ぎ（1 + over）まで出て、0.9 で止まり、ゆっくり 0（原画の形）へ戻って、次の溜めに入る
function swing(s, back, over) {
  const { P, strike, wind } = BEAT;
  s = ((s % P) + P) % P;
  if (s < strike) return -back + (1 + over + back) * (1 - (1 - s / strike) ** 3);
  if (s < P - wind) return 0.9 * (1 - sstep(0.5, P - wind - 0.4, s)) + (over + 0.1) * Math.exp(-(s - strike) * 7);
  return -back * sstep(0, 1, (s - (P - wind)) / wind);
}
// 水の流れの速さ（1 = ふだん）: 振り抜いた瞬間に一気に速くなり、溜めのあいだは遅くなる。流れた量は、その積分を表にして引く
const flowRate = (s) => (s < BEAT.P - BEAT.wind ? 1 + 2.6 * Math.exp(-s / 0.32) : 1 - 0.55 * sstep(0, 1, (s - (BEAT.P - BEAT.wind)) / BEAT.wind));
const FLOW_N = 512, FLOW = new Float32Array(FLOW_N + 1);
for (let i = 0; i < FLOW_N; i++) FLOW[i + 1] = FLOW[i] + flowRate((i + 0.5) / FLOW_N * BEAT.P) * BEAT.P / FLOW_N;
// ある時刻の拍子: s = 振り抜きの始まりからの秒、surge = せり出し、curl = 波頭の巻き込み、whip / whipA = 背から爪の先へ走る盛り上がりの位置と強さ、
// flow = 流れた量（秒相当）、boil = 線の揺らぎの強さ
export function waveBeat(time) {
  const { P, at, wind } = BEAT, raw = time - at, n = Math.floor(raw / P), s = raw - n * P;
  const f = s / P * FLOW_N, i = Math.min(Math.floor(f), FLOW_N - 1);
  const sw = s > P - 0.05 ? s - P : s, x = (sw + 0.05) / 0.40, on = x >= 0 && x <= 1;
  return {
    s,
    surge: swing(s, 0.42, 0.12) + 0.08 * Math.sin(time * 1.1),
    curl: swing(s - 0.07, 0.5, 0.16) + 0.10 * Math.sin(time * 1.1 - 0.6),
    whip: on ? -0.12 + 1.3 * (1 - (1 - x) ** 2) : -1,
    whipA: on ? Math.sin(Math.PI * x) ** 0.8 : 0,
    flow: n * FLOW[FLOW_N] + FLOW[i] + (FLOW[i + 1] - FLOW[i]) * (f - i),
    boil: 1 + (s < P - wind ? 1.6 * Math.exp(-s / 0.5) : 0),
  };
}

// 骨組みの動き（テクスチャpx上の変位と奥行きの変化）。大波の面・水の帯・しぶきが同じ式で動くよう、1か所にまとめてある。
// move = 0 のとき変位はゼロで、原画そのままの形になる。fine = 0 にすると、細かいふるえ（4〜6）を除いた大きな動きだけになる
// （水の帯や流線は、細かいふるえまで拾うと線がガタつくので、大きな動きだけに乗せる）
export const WAVE_DEFORM = `
  uniform float uSurge, uCurl, uWhip, uWhipA;
  vec2 rotW(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
  vec3 waveDeformK(vec2 t, float z, float T, float move, float fine) {
    float hgt = 1.0 - smoothstep(150.0, 1400.0, t.y);
    vec2 d = vec2(0.0);
    // 1. 波全体が持ち上がり、前へせり出す（溜めでは沈んで引く）
    d.y -= hgt * hgt * 70.0 * uSurge;
    d.x += hgt * 85.0 * uSurge;
    // 2. 波頭の巻き込み：空洞の中心のまわりに回る
    vec2 C = vec2(1712.0, 840.0), r = t - C;
    float dist = length(r);
    float wc = smoothstep(1252.0, 1702.0, t.x) * (1.0 - smoothstep(700.0, 1150.0, t.y));
    float curl = wc * smoothstep(60.0, 600.0, dist);
    d += rotW(r, curl * 0.17 * uCurl) - r;
    // 3. 振り抜きの力が、背の付け根から波頭を越えて爪の先へ走る（輪郭が盛り上がり、先へ押し出される）
    vec2 rn = t - vec2(1250.0, 1400.0); rn /= max(length(rn), 1.0);
    float ua = (2.90 - atan(-rn.y, rn.x)) / 2.2, wq = (ua - uWhip) / 0.13;
    float wb = exp(-wq * wq) * uWhipA * hgt;
    d += (rn * 40.0 + vec2(-rn.y, rn.x) * 36.0) * wb;
    // 4. 波の背を駆け上がる流れ
    d.y += fine * hgt * (1.0 - wc) * 12.0 * sin(t.x * 0.012 + t.y * 0.004 - T * 3.0);
    // 5. 爪の先のふるえ
    float fin = fine * wc * smoothstep(250.0, 700.0, dist);
    d += fin * 14.0 * vec2(sin(t.y * 0.05 + T * 4.0), cos(t.x * 0.045 + T * 3.3));
    // 6. 手前の泡の上下
    float wf = fine * (1.0 - smoothstep(632.0, 1012.0, t.x)) * smoothstep(650.0, 1000.0, t.y) * (1.0 - smoothstep(1040.0, 1190.0, t.y));
    d.y += wf * 14.0 * sin(T * 1.3 + t.x * 0.01);
    // 奥行き：ひさしと爪は巻き込みに合わせて手前へ出入りし、爪先は細かく前後する
    float zz = z * (1.0 + move * 0.10 * wc * uCurl) + move * (curl * 0.7 * uCurl + hgt * 0.35 * uSurge + wb * 0.5 + fin * 0.22 * sin(t.x * 0.03 + T * 3.7));
    return vec3(t + d * move, zz);
  }
  vec3 waveDeform(vec2 t, float z, float T, float move) { return waveDeformK(t, z, T, move, 1.0); }`;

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
    uSurge: { value: 0 }, uCurl: { value: 0 }, uWhip: { value: -1 }, uWhipA: { value: 0 }, uFlow: { value: 0 }, uBoil: { value: 1 },
    uCanon: { value: new Vector3(...(canon || meta.canon || [0, 0, 46])) },      // 省略時は、形を作ったときの視点
  };

  // 骨組みの動きは WAVE_DEFORM（上）。uMove=0 のとき変位はゼロで、原画そのままの形になる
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
    ${WAVE_DEFORM}
    void main() {
      vec2 t = position.xy / ${meta.xyScale}.0;                 // テクスチャ上の位置（px、左上原点）
      float z = aZ / ${ZS}.0;
      vGap = abs(aZ - aZ2) / ${ZS}.0;                           // 対になる面（表と裏）との奥行きの差。薄い所ほど小さい
      // 模様の位置は「決まった視点から原画へ投影した位置」。三角形が奥行き方向に傾いていても模様が1/10画素もずれないよう、
      // 同次座標（t*k, k）で渡して画素ごとに割り戻す（静止時の形で決めるので、動いても模様は面に張り付いたまま）
      float k0 = 1.0 - z / uCanon.z;
      vTk = vec3(t * k0, k0);
      vec3 e = waveDeform(t, z, uTime, uMove);
      vec2 tp = e.xy;
      float zz = e.z;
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
    uniform float uTime, uMove, uGrain, uIdent, uFlow, uBoil;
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
      return n * w * vec2(0.00062, 0.0012) * uMove * uBoil;
    }
    float h11(float n) { return fract(sin(n * 127.1 + 0.37) * 43758.5453); }
    // 波の中を流れる筋と粒: 水が巻き込みの向き（空洞の中心のまわり）へ流れ続けて見えるように、縹の筋と白い粒を流す。
    // 藍の地の上にだけ描くので、原画の縞・粒・墨の線は隠さない。1秒に12コマで描き替える（手描きのコマ送り）。
    // 止めているとき（uMove = 0）は何も描かず、原画の色のまま
    vec3 flowInk(vec3 col, vec2 t) {
      if (uMove < 0.5) return col;
      vec2 rc = t - vec2(1712.0, 840.0);
      float r = length(rc), ph = atan(-rc.y, -rc.x);                      // ph は流れの向きに増える（下 → 波面 → 上 → 波頭）
      float zone = smoothstep(240.0, 360.0, r) * (1.0 - smoothstep(1040.0, 1200.0, r)) * (1.0 - smoothstep(2.3, 2.8, abs(ph)));
      if (zone < 0.01) return col;
      vec3 dn = col - lin(NAVY), dm = col - lin(MID);
      float onNavy = 1.0 - smoothstep(0.0003, 0.0030, dot(dn, dn)), onMid = 1.0 - smoothstep(0.0003, 0.0030, dot(dm, dm));
      float fl = floor(uFlow * 12.0) / 12.0;
      float lf = r / 46.0 + 0.4 * sin(ph * 2.0 + 0.6), L = floor(lf), fy = fract(lf) - 0.5, R = (L + 0.5) * 46.0;
      float px = max(fwidth(r), 0.5) / 46.0;                              // 画面の1画素（筋の列の幅を1として）
      // 筋: 列ごとに、先が太く尾を引く長短の筋（彗星の形）が流れる
      float a = ph * R / 340.0 - fl * (1.35 + 0.5 * h11(L)) + h11(L + 3.7) * 9.0, k = floor(a);
      float xq = fract(a) / (0.50 + 0.45 * h11(L * 1.7 + k * 5.3));
      float hw = (0.15 + 0.19 * h11(L * 2.3 + k * 1.9)) * pow(min(xq, 1.0), 0.75) * (1.0 - smoothstep(0.84, 1.0, xq));
      float st = (1.0 - smoothstep(hw - px, hw + px, abs(fy + 0.10 * sin(a * 2.0)))) * step(0.34, h11(L * 3.1 + k * 7.7)) * step(1.5 * px, hw);
      col = mix(col, lin(MID), st * onNavy * zone);
      // 細い水色の線: 筋より速く走る、光る流れ線。藍と縹のどちらの上にも描く
      float lf2 = r / 31.0 + 0.5 * sin(ph * 1.7 + 2.1), L2 = floor(lf2), fy2 = fract(lf2) - 0.5, px2 = px * 46.0 / 31.0;
      float a3 = ph * (L2 + 0.5) * 31.0 / 420.0 - fl * (2.3 + 0.9 * h11(L2 + 2.2)) + h11(L2 + 8.1) * 11.0, k3 = floor(a3);
      float xq3 = fract(a3) / (0.35 + 0.4 * h11(L2 * 1.3 + k3 * 4.1));
      float hw3 = 0.085 * pow(min(xq3, 1.0), 0.6) * (1.0 - smoothstep(0.86, 1.0, xq3));
      float hl = (1.0 - smoothstep(hw3 - px2, hw3 + px2, abs(fy2))) * step(0.55, h11(L2 * 5.3 + k3 * 2.7)) * step(1.2 * px2, hw3);
      col = mix(col, lin(PALE), hl * max(onNavy, onMid) * zone);
      // 粒: 筋より速く流れる
      float a2 = ph * R / 140.0 - fl * (4.2 + 1.2 * h11(L + 9.1)) + h11(L + 5.2) * 13.0, k2 = floor(a2);
      vec2 dc = vec2((fract(a2) - 0.5) * 140.0, (fy - (h11(L * 1.3 + k2 * 2.9) - 0.5) * 0.5) * 46.0);
      float rad = 4.0 + 5.0 * h11(L * 4.1 + k2 * 3.3);
      float dotOn = (1.0 - smoothstep(rad - px * 46.0, rad + px * 46.0, length(dc))) * step(0.62, h11(L * 6.3 + k2 * 1.7));
      return mix(col, lin(CREAM), dotOn * max(onNavy, onMid) * step(0.5, zone));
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
    vec3 col = flowInk(c.rgb, tpx);`);
  // 波の背中（原画には描かれていない側）: 藍の地に、波の峰と平行に流れる縹の帯・水色の細い筋・白い粒。峰には泡が爪の形でかぶさり、
  // 稜線（壁がごく薄い所）には墨の輪郭線が1本通る
  const matWallBack = mk('back', `
    vec4 wv = texture2D(tWater, vUv);
    if (wv.a < 0.5) discard;
    vec4 fo = texture2D(tFoam, vUv);
    vec3 printCol = mix(wv.rgb, fo.rgb, step(0.5, fo.a));
    vec2 t = vec2(vUv.x * ${W}.0, (1.0 - vUv.y) * ${H}.0);
    float s = vS, x = t.x - 0.35 * t.y - floor(uFlow * 12.0) / 12.0 * 230.0 * uMove;   // 模様は峰に沿って波頭のほうへ流れる（止めているときは動かない）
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
    beat: waveBeat(0),
    update(time, reduce) {
      uniforms.uTime.value = time; if (reduce) uniforms.uMove.value = 0;
      const b = g.userData.beat = waveBeat(time);
      uniforms.uSurge.value = b.surge; uniforms.uCurl.value = b.curl; uniforms.uWhip.value = b.whip; uniforms.uWhipA.value = b.whipA;
      uniforms.uFlow.value = b.flow; uniforms.uBoil.value = b.boil;
    },
  };
  return g;
}
