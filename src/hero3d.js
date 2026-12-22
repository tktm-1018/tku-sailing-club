// トップ画面の3Dシーン（浮世絵風：藍・墨・白の平塗りで描く海・大波・富士山・470級ヨット）
// ビルド: npx esbuild src/hero3d.js --bundle --minify --format=esm --outfile=js/hero3d.min.js
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Vector2, Vector3, Vector4, Group, Mesh,
  PlaneGeometry, SphereGeometry, CylinderGeometry, BoxGeometry, BufferGeometry,
  BufferAttribute, TextureLoader, ShaderMaterial, MeshToonMaterial, MeshBasicMaterial, DoubleSide, BackSide, FrontSide,
  HemisphereLight, DirectionalLight, Points, PointsMaterial, CanvasTexture, DataTexture,
  RedFormat, NearestFilter, SRGBColorSpace, NoToneMapping, CatmullRomCurve3, MathUtils
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { makeGreatWave3D } from './wave3d.js';
import { makeWaveFx } from './wave-fx.js';
import { makeLiveKit, liveBoatMaterials } from './live3d.js';
import { loadDinghy470, loadDinghyTextures, outlineNormals } from './dinghy470.js';

// ---- 色（藍・墨・白） ----
const C = {
  paper: new Color('#f1ead8'),
  white: new Color('#fbf8ef'),
  aiDeep: new Color('#0e2346'),
  ai: new Color('#1d3f75'),
  aiLight: new Color('#5d86b9'),
  aiPale: new Color('#a9bfd8'),
  sumi: new Color('#15171b'),
};
const SUN_DIR = new Vector3(0.45, 0.75, 0.5).normalize();
// 止まっているときのカメラの方位（艇のまわりの角度）。実写風の太陽は、そのカメラから見て右上の奥に置く（画面の右上に金色の光が来る）
const VIEW_BASE = 0.75;
const fromView = (a, el) => {
  const f = new Vector3(-Math.sin(VIEW_BASE), 0, -Math.cos(VIEW_BASE)), r = new Vector3(Math.cos(VIEW_BASE), 0, -Math.sin(VIEW_BASE));
  return f.multiplyScalar(Math.cos(a)).addScaledVector(r, Math.sin(a)).multiplyScalar(Math.cos(el)).setY(Math.sin(el)).normalize();
};
const LIVE_SUN = fromView(0.17, 0.36);
// 物に当たる主な光は、右手前の上から（逆光のままだと波も艇も暗く沈むので、空の金色とは別に持つ）
const LIVE_KEY = fromView(1.75, 0.58);

// 版画っぽく3段階に塗り分けるGLSL
const TOON = `
  uniform float uHi, uLo;
  vec3 toon3(vec3 n, vec3 l, vec3 dark, vec3 mid, vec3 light) {
    float d = dot(normalize(n), normalize(l));
    float a = smoothstep(uLo - fwidth(d), uLo + fwidth(d), d);
    float b = smoothstep(uHi - fwidth(d), uHi + fwidth(d), d);
    return mix(mix(dark, mid, a), light, b);
  }
  // 線の太さが画面の解像度に左右されないアンチエイリアス付きのstep
  float aastep(float t, float v) { float w = max(fwidth(v), 1e-4) * 0.8; return smoothstep(t - w, t + w, v); }
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;

// ---- 波（Gerstner）: シェーダーとJSで同じ式を使い、艇を波に乗せる ----
const WAVES = [
  [1.0, 0.25, 0.24, 28],
  [0.7, 0.75, 0.2, 15],
  [0.2, 1.0, 0.16, 9],
  [-0.6, 0.8, 0.1, 5.2],
];
const G = 9.8;
function waveHeight(x, z, t) {
  let y = 0;
  for (const [dx, dz, s, L] of WAVES) {
    const len = Math.hypot(dx, dz);
    const k = (2 * Math.PI) / L;
    const c = Math.sqrt(G / k);
    y += (s / k) * Math.sin(k * ((dx / len) * x + (dz / len) * z - c * t));
  }
  return y;
}
const waveGLSL = `
  uniform float uTime;
  const int NW = ${WAVES.length};
  uniform vec4 uWaves[NW];
  vec3 gerstner(vec3 p, out vec3 normal) {
    vec3 tangent = vec3(1.0, 0.0, 0.0);
    vec3 binormal = vec3(0.0, 0.0, 1.0);
    vec3 pos = p;
    for (int i = 0; i < NW; i++) {
      vec4 w = uWaves[i];
      vec2 d = normalize(w.xy);
      float k = 6.28318 / w.w;
      float c = sqrt(9.8 / k);
      float f = k * (dot(d, p.xz) - c * uTime);
      float a = w.z / k;
      pos.x += d.x * a * cos(f);
      pos.y += a * sin(f);
      pos.z += d.y * a * cos(f);
      tangent += vec3(-d.x * d.x * w.z * sin(f), d.x * w.z * cos(f), -d.x * d.y * w.z * sin(f));
      binormal += vec3(-d.x * d.y * w.z * sin(f), d.y * w.z * cos(f), -d.y * d.y * w.z * sin(f));
    }
    normal = normalize(cross(binormal, tangent));
    return pos;
  }
`;

function makeOcean(segments) {
  const geo = new PlaneGeometry(420, 420, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const mat = new ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOffset: { value: new Vector2() },
      uWaves: { value: WAVES.map(([a, b, c, d]) => new Vector4(a, b, c, d)) },
      uSun: { value: SUN_DIR }, uHi: { value: 0.93 }, uLo: { value: 0.72 },
      uDeep: { value: C.aiDeep }, uAi: { value: C.ai }, uLight: { value: C.aiLight },
      uPaper: { value: C.paper }, uWhite: { value: C.white }, uSumi: { value: C.sumi },
    },
    vertexShader: `
      ${waveGLSL}
      uniform vec2 uOffset;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        vec3 n;
        vec3 off = vec3(uOffset.x, 0.0, uOffset.y);
        vec3 p = gerstner(position + off, n) - off;
        vNormal = n;
        vHeight = p.y;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      ${TOON}
      uniform vec3 uSun, uDeep, uAi, uLight, uPaper, uWhite, uSumi;
      uniform float uTime;
      uniform vec2 uOffset;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      // 値ノイズとfBm（波の形をゆらがせる）
      float hsh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); vec2 w = f * f * (3.0 - 2.0 * f);
        return mix(mix(hsh(i), hsh(i + vec2(1, 0)), w.x), mix(hsh(i + vec2(0, 1)), hsh(i + vec2(1, 1)), w.x), w.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; } return v; }
      // 幅がいつも約1pxの線
      float hairline(float v, float px) { return 1.0 - smoothstep(0.0, fwidth(v) * px, abs(v)); }
      void main() {
        vec2 q = vWorld.xz + uOffset;
        float dist = length(vWorld.xz - cameraPosition.xz);
        float near = 1.0 - smoothstep(20.0, 60.0, dist);
        // 北斎の版の色（原画から採った藍・縹・水色・胡粉）
        vec3 NAVY = pow(vec3(0.118, 0.227, 0.392), vec3(2.2)), MID = pow(vec3(0.184, 0.396, 0.588), vec3(2.2)), PALE = pow(vec3(0.663, 0.776, 0.827), vec3(2.2)), FOAM = pow(vec3(0.965, 0.945, 0.878), vec3(2.2)), LINE = pow(vec3(0.09, 0.141, 0.251), vec3(2.2));
        vec2 dir = normalize(vec2(1.0, 0.25)), perp = vec2(-dir.y, dir.x);
        float along = dot(q, dir), across = dot(q, perp);
        float n = fbm(q * 0.12 + vec2(uTime * 0.03, 0.0));
        float hh = vHeight + (n - 0.5) * 0.6;
        // 面の向きで藍と縹を平塗りで塗り分ける（日の当たる斜面が縹）
        float lit = dot(normalize(vNormal), uSun) - 0.9 + hh * 0.1;
        vec3 col = mix(NAVY, MID, aastep(0.0, lit));
        // 斜面を走る長い筋（原画の右下の波のような藍と水色の縞）
        float st = sin(across * 2.1 + n * 9.0 + along * 0.05);
        float st2 = sin(across * 5.3 + n * 14.0 - along * 0.08);
        float slope = smoothstep(-0.9, -0.1, hh) * (1.0 - smoothstep(0.3, 0.6, hh));
        col = mix(col, NAVY, aastep(0.8, st) * slope * near);
        col = mix(col, MID, aastep(0.93, st2) * slope * near);
        col = mix(col, PALE, aastep(0.975, -st) * slope * near * 0.85);
        // 波頭：爪のように割れた白い泡。下に水色の帯、縁は細い藍の線
        // 指のように分かれた泡の縁（太い指＋細い指）
        float claw = 0.22 * pow(abs(sin(along * 1.7 + n * 10.0)), 0.6) + 0.08 * abs(sin(along * 5.3 + n * 21.0)) + 0.1 * fbm(q * 1.6);
        float c = 0.5 + claw;
        col = mix(col, PALE, aastep(c - 0.13, hh));
        col = mix(col, FOAM, aastep(c, hh));
        col = mix(col, LINE, hairline(hh - c, 1.4) * near);
        // 泡の下に散る白い粒
        vec2 cell = floor(q * 2.2), fr = fract(q * 2.2) - 0.5;
        float r = hsh(cell);
        float dotm = (1.0 - smoothstep(0.08, 0.08 + fwidth(fr.x) * 1.5, length(fr - (vec2(hsh(cell + 3.1), hsh(cell + 7.7)) - 0.5) * 0.6)));
        col = mix(col, FOAM, dotm * step(0.72, r) * aastep(c - 0.75, hh) * (1.0 - aastep(c - 0.13, hh)) * near);
        // 遠くは紙の色に溶かす（浮世絵の水平線）
        col = mix(col, mix(uAi, uPaper, 0.55), smoothstep(70.0, 150.0, dist));
        col = mix(col, uPaper, smoothstep(150.0, 205.0, dist));
        col *= 0.96 + 0.06 * grain(floor(gl_FragCoord.xy / 2.0));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(geo, mat);
}

// ---- 空: 紙の色＋上部の藍のぼかし＋横にたなびく雲 ----
function makeSky() {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { uHi: { value: 0.5 }, uLo: { value: 0.0 }, uPaper: { value: C.paper }, uAi: { value: C.ai }, uPale: { value: C.aiPale }, uWhite: { value: C.white } },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      ${TOON}
      uniform vec3 uPaper, uAi, uPale, uWhite;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = uPaper;
        // 原画のように水平線の近くを墨のぼかしで暗くする
        col = mix(col, vec3(0.50, 0.50, 0.49), (1.0 - smoothstep(0.0, 0.16, h)) * 0.55);
        col = mix(col, uPale, smoothstep(0.18, 0.32, h) * 0.55);
        col = mix(col, uAi, smoothstep(0.32, 0.6, h));
        // たなびく雲（平らな帯）
        float az = atan(d.x, d.z);
        float band = sin(az * 3.0 + 1.3) * 0.5 + sin(az * 7.0) * 0.2;
        float c1 = 1.0 - aastep(0.012 + 0.01 * sin(az * 11.0), abs(h - 0.13 - band * 0.025));
        float c2 = 1.0 - aastep(0.009 + 0.008 * sin(az * 9.0 + 2.0), abs(h - 0.22 - band * 0.03));
        col = mix(col, uWhite, max(c1, c2) * 0.9);
        col *= 0.97 + 0.05 * grain(floor(gl_FragCoord.xy / 2.0));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(new SphereGeometry(400, 64, 32), mat);
}

// ---- 墨の輪郭線（裏返した一回り大きい殻） ----
function outlineOf(mesh, thick = 0.035) {
  const mat = new ShaderMaterial({
    side: BackSide,
    uniforms: { uThick: { value: thick }, uSumi: { value: C.sumi } },
    vertexShader: `uniform float uThick; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position + normal * uThick, 1.0); }`,
    fragmentShader: `uniform vec3 uSumi;
void main() {
  gl_FragColor = vec4(uSumi, 1.0);
  #include <colorspace_fragment>
}`,
  });
  const o = new Mesh(mesh.geometry, mat);
  o.position.copy(mesh.position); o.rotation.copy(mesh.rotation); o.scale.copy(mesh.scale);
  return o;
}

function toonGradient() {
  const t = new DataTexture(new Uint8Array([70, 160, 255]), 3, 1, RedFormat);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}
const GRAD = toonGradient();
const toon = (color, extra = {}) => new MeshToonMaterial({ color, gradientMap: GRAD, ...extra });

function dotTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#15171b'; x.beginPath(); x.arc(16, 16, 15, 0, Math.PI * 2); x.fill();
  x.fillStyle = '#fbf8ef'; x.beginPath(); x.arc(16, 16, 11, 0, Math.PI * 2); x.fill();
  return new CanvasTexture(c);
}

// ---- 大波: 北斎「神奈川沖浪裏」（1831年頃・パブリックドメイン）を一から起こした立体モデル（形と描き方は src/wave3d.js） ----
// ここで足すのは、波頭から散る白い粒（原画の「雪」のようなしぶき）だけ。粒も立体モデルと同じ「決まった視点」からの視線に沿って
// 置くので、止まっているカメラからは、原画の爪の並ぶあたりから散って見える
function plainDot() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#f6f1e0'; x.beginPath(); x.arc(16, 16, 14, 0, Math.PI * 2); x.fill();
  return new CanvasTexture(c);
}
function makeWaveSpray(wave) {
  const { uniforms, meta } = wave.userData, PPU = meta.ppu, BASEY = meta.baseY, CX = meta.size[0] / 2;
  const N = 160, sp = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(sp, 3));
  const pts = new Points(geo, new PointsMaterial({ size: 0.3, map: plainDot(), transparent: true, depthWrite: false, alphaTest: 0.4 }));
  pts.frustumCulled = false;
  pts.userData.update = (time, reduce) => {
    const C = uniforms.uCanon.value;
    for (let i = 0; i < N; i++) {
      const a = seed[i * 4], b = seed[i * 4 + 1], c = seed[i * 4 + 2], d = seed[i * 4 + 3];
      const life = reduce ? a : (time * (0.12 + 0.08 * c) + a) % 1;
      // 原画の上の位置（爪の並ぶあたり）から出て、右下へ落ちる
      const x = (1702 + b * 560 - CX) / PPU + life * (1.5 + c * 2.0);
      const y = (BASEY - (320 + d * 460)) / PPU + life * 1.2 - life * life * 7.0;
      const k = 1 - (6.3 + (d - 0.5)) / C.z;         // 爪（最大で約4.7、うねりで約6まで出る）より手前
      sp[i * 3] = C.x + k * (x - C.x);
      sp[i * 3 + 1] = C.y + k * (y - C.y);
      sp[i * 3 + 2] = C.z * (1 - k);
    }
    geo.attributes.position.needsUpdate = true;
  };
  return pts;
}

// ---- 富士山: 藍の山肌＋ギザギザの雪 ----
function makeFuji() {
  const geo = new CylinderGeometry(5.5, 38, 18, 64, 8, true);
  const mat = new ShaderMaterial({
    uniforms: { uAi: { value: C.ai }, uDeep: { value: C.aiDeep }, uWhite: { value: C.white }, uSumi: { value: C.sumi }, uPaper: { value: C.paper } },
    vertexShader: `varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform vec3 uAi, uDeep, uWhite, uSumi, uPaper;
      varying vec3 vP;
      float aastep(float t, float v) { float w = max(fwidth(v), 1e-4) * 0.8; return smoothstep(t - w, t + w, v); }
      void main() {
        float a = atan(vP.x, vP.z);
        float snow = 3.0 + 1.6 * abs(sin(a * 9.0)) + 0.6 * sin(a * 23.0);
        vec3 col = mix(uDeep, uAi, smoothstep(-7.0, 4.0, vP.y));
        col = mix(col, uSumi, aastep(snow - 0.35, vP.y));
        col = mix(col, uWhite, aastep(snow, vP.y));
        col = mix(col, uPaper, 0.2);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const top = new Mesh(new CylinderGeometry(5.5, 5.5, 0.01, 64), new MeshBasicMaterial({ color: C.white }));
  top.position.y = 9;
  const g = new Group();
  g.add(new Mesh(geo, mat), top);
  return g;
}

// ---- 帆 ----
function makeSail(width, height, texture) {
  const geo = new PlaneGeometry(1, 1, 18, 32);
  const base = geo.attributes.position.array.slice();
  const mesh = new Mesh(geo, toon(C.white, { map: texture, side: DoubleSide }));
  mesh.userData = { base, width, height };
  return mesh;
}
function shapeSail(mesh, t, camber, flutter) {
  const { base, width, height } = mesh.userData;
  const arr = mesh.geometry.attributes.position.array;
  for (let i = 0; i < arr.length; i += 3) {
    const u = base[i] + 0.5, v = base[i + 1] + 0.5;
    const chord = width * (1 - v * 0.96);
    arr[i] = -u * chord;
    arr[i + 1] = v * height;
    arr[i + 2] = Math.sin(Math.PI * Math.min(u * 1.15, 1)) * chord * camber + Math.sin(t * 9 + v * 6 + u * 4) * flutter * u * (0.4 + v);
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}
function sailTexture(label) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 2048;
  const x = c.getContext('2d');
  x.fillStyle = '#fbf8ef'; x.fillRect(0, 0, 1024, 2048);
  // パネルの縫い目、バテン、墨の縁取り（ラフ・リーチ・フット）
  x.strokeStyle = 'rgba(21,23,27,0.22)'; x.lineWidth = 4;
  for (let y = 150; y < 2048; y += 170) { x.beginPath(); x.moveTo(0, y); x.lineTo(1024, y + 40); x.stroke(); }
  x.strokeStyle = 'rgba(29,63,117,0.55)'; x.lineWidth = 14;
  for (const y of [420, 820, 1220, 1620]) { x.beginPath(); x.moveTo(1024, y); x.lineTo(700, y + 20); x.stroke(); }
  x.strokeStyle = '#15171b'; x.lineWidth = 26;
  x.beginPath(); x.moveTo(13, 0); x.lineTo(13, 2048); x.moveTo(1011, 0); x.lineTo(1011, 2048); x.moveTo(0, 2035); x.lineTo(1024, 2035); x.stroke();
  if (label === 'NUM') {
    // 470級のマークと帆番号（東経大の艇 JPN 4463）
    x.textAlign = 'center';
    x.fillStyle = '#1d3f75'; x.font = 'italic 900 150px "Noto Sans JP", sans-serif';
    x.fillText('470', 360, 560);
    x.fillStyle = '#15171b'; x.font = '900 190px "Noto Sans JP", sans-serif';
    x.fillText('JPN', 420, 1020);
    x.fillText('4463', 450, 1240);
  } else if (label) {
    x.fillStyle = '#1d3f75'; x.font = '800 210px "Shippori Mincho B1", serif'; x.textAlign = 'center';
    x.fillText(label, 400, 760);
    x.fillStyle = '#15171b'; x.font = '800 120px "Shippori Mincho B1", serif';
    x.fillText('470', 400, 920);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Blenderで作った470級（船体・リグ・乗員）を読み込み、版画風の材質と墨の輪郭線に置き換える
const MAT_COLORS = {
  hull: C.white, deck: new Color('#dfe6ee'), cockpit: C.aiPale, stripe: C.ai,
  spar: C.sumi, rope: C.sumi, foil: C.sumi, skin: new Color('#e9c9a6'), suit: C.sumi, vest: C.ai, cap: C.white,
};
function dressModel(root) {
  const mats = {};
  const outlines = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.material && o.material.name) || 'hull';
    const flat = name === 'rope' || name === 'spar' || name === 'foil';
    mats[name] = mats[name] || (flat ? new MeshBasicMaterial({ color: MAT_COLORS[name] || C.sumi }) : toon(MAT_COLORS[name] || C.white, { side: DoubleSide }));
    o.material = mats[name];
    if (!flat) outlines.push(o);
  });
  outlines.forEach((o) => {
    const ol = outlineOf(o, o.name.startsWith('Hull') ? 0.022 : 0.012);
    o.parent.add(ol);
  });
  return root;
}

// AIで作った艇（写真から生成。帆・乗員まで1つのメッシュ）：テクスチャを生かしつつ3段階の陰影と墨の輪郭で浮世絵の世界に合わせる
const AI_SCALE = 5.6;
let modelTexUrl = '';
function makeAiBoat(model) {
  const boat = new Group();
  // テクスチャは別のJPG（画像として読むので制限の厳しい表示環境でも読める）
  const map = new TextureLoader().load(modelTexUrl);
  map.flipY = false; map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
  const LM = liveBoatMaterials(), looks = { swap: [], printOnly: [] };
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = toon(C.white, { map, side: DoubleSide });
    looks.swap.push([o, o.material, LM.hull(map)]);
    const ol = outlineOf(o, 0.0035);
    o.parent.add(ol); looks.printOnly.push(ol);
  });
  model.scale.setScalar(AI_SCALE);
  const Y0 = -0.045 * AI_SCALE; // 喫水線を海面に合わせる
  model.position.y = Y0;
  boat.add(model);

  // マスト・ブーム・ステー・帆は自前（帆は風で動かす）
  const ink = new MeshBasicMaterial({ color: C.sumi });
  const MX = -0.02 * AI_SCALE, DECK = Y0 + 0.11 * AI_SCALE, BOOM = Y0 + 0.2 * AI_SCALE, TOP = DECK + 6.6;
  const rod = (a, b, r) => {
    const d = new Vector3().subVectors(b, a);
    const m = new Mesh(new CylinderGeometry(r, r, d.length(), 8), ink);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    looks.swap.push([m, ink, r > 0.03 ? LM.spar : LM.wire]);
    return m;
  };
  const mastFoot = new Vector3(MX, DECK, 0), mastTop = new Vector3(MX - 0.25, TOP, 0);
  boat.add(rod(mastFoot, mastTop, 0.05));
  const hound = mastFoot.clone().lerp(mastTop, 0.78);
  const bow = new Vector3(0.37 * AI_SCALE, DECK, 0);
  boat.add(rod(hound, bow, 0.012));
  for (const z of [-0.45, 0.45]) boat.add(rod(hound, new Vector3(MX - 0.2, DECK, z), 0.01));

  const boomPivot = new Group();
  boomPivot.position.set(MX - 0.02, BOOM, 0);
  boomPivot.add(rod(new Vector3(0, 0, 0), new Vector3(-2.45, 0, 0), 0.045));
  const main = makeSail(2.45, TOP - BOOM - 0.2, sailTexture('NUM'));
  main.position.set(0, 0.04, 0);
  boomPivot.add(main);
  boat.add(boomPivot);
  const jibPivot = new Group();
  jibPivot.position.copy(bow);
  const jib = makeSail(1.5, hound.distanceTo(bow) - 0.1, sailTexture());
  jib.rotation.z = Math.atan2(bow.x - hound.x, hound.y - bow.y) * 0.95;
  jibPivot.add(jib);
  boat.add(jibPivot);
  looks.swap.push([main, main.material, LM.sail(main.material.map)], [jib, jib.material, LM.sail(jib.material.map)]);
  boat.userData = { bowX: 0.37 * AI_SCALE, boomPivot, main, jibPivot, jib, looks };
  return boat;
}

function makeBoat(model) {
  let isAi = false;
  model.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'ai_boat') isAi = true; });
  if (isAi) return makeAiBoat(model);
  const boat = new Group();
  boat.add(dressModel(model));

  const boomPivot = new Group();
  boomPivot.position.set(0.55, 1.25, 0);
  const main = makeSail(2.55, 5.6, sailTexture('TKU'));
  main.position.set(0, 0.06, 0);
  boomPivot.add(main);
  boat.add(boomPivot);

  const jibPivot = new Group();
  jibPivot.position.set(2.2, 0.52, 0);
  const jib = makeSail(1.55, 4.2, sailTexture());
  jib.rotation.z = 0.36;
  jibPivot.add(jib);
  boat.add(jibPivot);

  boat.userData = { boomPivot, main, jibPivot, jib };
  return boat;
}

// ---- 一から起こした470級（models/dinghy470.model.js。形は tools/boat3d、読み込みと動かし方は src/dinghy470.js） ----
// 版画の見え方: 塗装の面は、頂点の色を版画の色（白・薄藍・縹・藍・墨）に置き換えて3段階に塗る。金属（マスト・ブーム・ワイヤー・金具）は墨一色。
// 乗員の人形（スキッパーとクルー）も同じ塗り方で、服は藍・縹・墨、肌（顔と手）だけは紙の色。canvas に data-crew="off" と書くと人形を乗せない。
// 帆は版画用の絵（墨の縁取り、藍の級章、墨の番号）。実写の見え方: live3d.js の材質と、写真のような色の帆の絵。
// 艇の座標は「船尾が原点、基準線が高さ0」なので、海の上で艇を回す中心（船尾から DINGHY_X）と喫水線を原点に合わせて置く。
// 船首は、これまでの艇と同じ位置（+2.07）に来る
const DINGHY_X = 2.63;
function printPaint() {
  const m = toon(new Color('#ffffff'), { vertexColors: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uInkW: { value: C.white }, uInkP: { value: C.aiPale }, uInkL: { value: C.aiLight }, uInkA: { value: C.ai }, uInkS: { value: C.sumi } });
    // 明るい色（船体・デッキ・板・白いロープ）は白、灰色（滑り止め）は薄藍、濃い灰色・黒は墨、色のついたロープは藍か縹
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <color_pars_fragment>', '#include <color_pars_fragment>\nuniform vec3 uInkW, uInkP, uInkL, uInkA, uInkS;')
      .replace('#include <color_fragment>', `
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  {
    float lum = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float sat = max(vColor.r, max(vColor.g, vColor.b)) - min(vColor.r, min(vColor.g, vColor.b));
    vec3 ink = lum > 0.7 ? uInkW : lum > 0.4 ? uInkP : lum > 0.15 ? uInkL : uInkS;
    if (sat > 0.25) ink = lum > 0.4 ? uInkL : uInkA;
    diffuseColor.rgb *= ink;
  }
#endif`);
  };
  return m;
}
// 墨の輪郭線（裏返した一回り大きい殻）。角で殻が割れないよう、同じ位置の頂点で平均した法線（onormal）の向きへふくらませる。
// 白い大きな面（船体・デッキ・センターボード・ラダー）は太く、ロープ・金具・ワイヤーは細く（細い物が、墨の線として読める太さになる）
function inkShell(thick, thin) {
  return new ShaderMaterial({
    side: BackSide, vertexColors: true,
    uniforms: { uThick: { value: thick }, uThin: { value: thin }, uSumi: { value: C.sumi } },
    vertexShader: `attribute vec3 onormal; uniform float uThick, uThin;
void main() {
  float lum = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + onormal * (lum > 0.84 ? uThick : uThin), 1.0);
}`,
    fragmentShader: `uniform vec3 uSumi;
void main() {
  gl_FragColor = vec4(uSumi, 1.0);
  #include <colorspace_fragment>
}`,
  });
}
function makeDinghy(d, tex) {
  const boat = new Group(), LM = liveBoatMaterials(), looks = { swap: [], printOnly: [] };
  const paint = printPaint(), ink = new MeshBasicMaterial({ color: C.sumi }), shell = inkShell(0.02, 0.006);
  const skin = toon(C.paper.clone());                   // 乗員の顔と手は、紙の色に墨の輪郭
  // 水よけの見えないふた: コックピットの床は喫水線より低いので、そのままだと海の面が船の中に描かれる。色は描かず奥行きだけ書く板を、
  // 艇のあと・海の前に描く（海の renderOrder は 2）
  const lid = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
  for (const { mesh, kind, slot } of d.meshes) {
    if (kind === 'mask') { mesh.material = lid; mesh.renderOrder = 1; continue; }
    if (kind === 'sail') {
      // メインは表と裏が別の面（番号がどちらからも正しく読める）。ジブは1枚を両面から見る
      const side = slot === 'sail_jib' ? DoubleSide : FrontSide;
      mesh.material = toon(new Color('#ffffff'), { map: tex.print[slot] || null, side });
      looks.swap.push([mesh, mesh.material, LM.sail(tex.live[slot] || null, side)]);
      continue;
    }
    mesh.material = kind === 'metal' ? ink : kind === 'skin' ? skin : paint;
    looks.swap.push([mesh, mesh.material, kind === 'metal' ? LM.metal : LM.paint]);
    if (!mesh.geometry.attributes.onormal) outlineNormals(mesh.geometry);
    const ol = new Mesh(mesh.geometry, shell);          // 部品の子にするので、ブームや舵と一緒に動く
    mesh.add(ol); looks.printOnly.push(ol);
  }
  d.root.position.set(-DINGHY_X, -d.meta.waterline, 0);
  boat.add(d.root);
  boat.userData = { bowX: d.meta.length - DINGHY_X, dinghy: d, looks };
  return boat;
}

// モデルはJSモジュール（GLBをbase64で埋め込んだもの）として読む。
// fetchやWebAssemblyを使わないので、制限の厳しい表示環境でも読み込める
async function loadModel(url) {
  const { default: b64 } = await import(/* @vite-ignore */ url);
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bin.buffer, '');
  return gltf.scene;
}

// カモメ（遠くを飛ぶ「く」の字の鳥）
function makeGulls(n) {
  const g = new Group();
  const mat = new MeshBasicMaterial({ color: C.sumi, side: DoubleSide });
  for (let i = 0; i < n; i++) {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, -0.5, 0.15, -0.9, -0.15, 0, 0, 0, 0, 0, -0.5, 0.15, 0.9, -0.15, 0, 0]), 3));
    const b = new Mesh(geo, mat);
    b.userData = { phase: Math.random() * 6.28, r: 18 + Math.random() * 16, h: 9 + Math.random() * 6, sp: 0.08 + Math.random() * 0.06, off: Math.random() * 6.28 };
    g.add(b);
  }
  return g;
}

function makeSpray() {
  const N = 220;
  const geo = new BufferGeometry();
  const p = new Float32Array(N * 3), vel = new Float32Array(N * 3), life = new Float32Array(N);
  p.fill(-99);
  geo.setAttribute('position', new BufferAttribute(p, 3));
  const pts = new Points(geo, new PointsMaterial({ size: 0.16, map: dotTexture(), transparent: true, depthWrite: false, alphaTest: 0.4 }));
  pts.frustumCulled = false;
  pts.userData = { p, vel, life, N, next: 0 };
  return pts;
}

export function initHero3D(canvas, { onReady, onLook } = {}) {
  const isMobile = matchMedia('(max-width: 768px)').matches;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    return null; // WebGLが使えない端末は静止画のまま
  }
  // 描く細かさ。実写風は版画より描く量が多い（ソフトウェア描画で比べて約3.6倍）ので、版画より少し粗くする。
  // それでも遅い端末では PR_LIVE を1段ずつ下げる（下の「重さの見張り」）
  const PR_PRINT = Math.min(devicePixelRatio, isMobile ? 1.75 : 2);
  const PR_LIVE = [...new Set([Math.min(devicePixelRatio, isMobile ? 1.25 : 1.5), Math.min(devicePixelRatio, 1), 0.7])];
  renderer.setPixelRatio(PR_PRINT);
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = C.paper;
  scene.fog = new Fog(C.paper, 120, 380);
  const camera = new PerspectiveCamera(42, 1, 0.1, 900);

  const printSky = makeSky();
  scene.add(printSky);
  const ocean = makeOcean(isMobile ? 220 : 400);
  ocean.renderOrder = 2;   // 海は、艇と「水よけのふた」（renderOrder 1）のあとに描く（海の面を船の中に描かないため）
  scene.add(ocean);
  const hemi = new HemisphereLight('#ffffff', '#9fb4cf', 1.4);
  scene.add(hemi);
  const sun = new DirectionalLight('#ffffff', 2.2);
  sun.position.copy(SUN_DIR).multiplyScalar(50);
  scene.add(sun);

  // 艇のモデルを読み込んでから表示（読み込み中は写真のまま）。data-model が dinghy470.model.js なら一から起こした艇、
  // それ以外はこれまでの艇（写真からAIで作ったもの）
  const boat = new Group();
  scene.add(boat);
  let loaded = false, introStart = 0;
  const modelUrl = new URL(canvas.dataset.model || 'models/boat470.model.js', document.baseURI).href;
  modelTexUrl = modelUrl.replace(/\.model\.js$/, '.jpg');
  const boatReady = /dinghy470\.model\.js/.test(modelUrl)
    ? Promise.all([loadDinghy470(modelUrl), loadDinghyTextures(modelUrl, 'print'), loadDinghyTextures(modelUrl)])
      .then(([d, print, live]) => { d.setCrew(canvas.dataset.crew !== 'off'); return makeDinghy(d, { print, live }); })
    : loadModel(modelUrl).then(makeBoat);
  boatReady.then((b) => {
    while (b.children.length) boat.add(b.children[0]);
    boat.userData = b.userData;
    applyLook();
    loaded = true;
  }).catch((e) => { console.warn('boat model', e); loaded = true; }); // 艇が読めなくても海の3Dは出す
  const gulls = makeGulls(isMobile ? 4 : 7);
  scene.add(gulls);
  const spray = makeSpray();
  scene.add(spray);
  // 大波（立体モデル）は形と模様が読めてから海に置く。読めなかった場合は大波なしで、ほかの3Dはそのまま出す
  const greatWave = new Group();
  scene.add(greatWave);
  let waveDone = false;
  makeGreatWave3D({ modelUrl: new URL(canvas.dataset.wave || 'models/wave3d.model.js', document.baseURI).href })
    .then((w) => {
      // スクロールでカメラが艇の横へ回ると大波は画面の外に出るので、そのあいだは描かない（形を包む球が入っているので判定は安全）
      w.traverse((o) => { if (o.isMesh) o.frustumCulled = true; });
      // fx = 大波の一振りに合わせて現れる水の帯と弾けるしぶき（版画の見え方のときだけ）
      const sp = makeWaveSpray(w), fx = makeWaveFx(w, { mobile: isMobile });
      if (canvas.dataset.clear) fx.userData.clear = { camera, rects: textRects };
      greatWave.add(w, sp, fx); greatWave.userData = { wave: w, spray: sp, fx };
      attachLiveWave(); applyLook();
    })
    .catch((e) => { console.warn('wave model', e); })
    .finally(() => { waveDone = true; });
  // 水の帯に横切らせない文字（canvas の data-clear に書いたセレクタの要素。見出しなど）が、いま画面で占めている範囲を、1字ずつの
  // 長方形 [左, 下, 右, 上]（画面の端を -1〜1 とする座標）で返す。文字の節を1つずつ測るので、文字を1字ずつ包む仕掛け（SplitText）に
  // 組み替えられたあとでも、文字そのものの範囲になる。行の箱は字の見える所より上下に広い（書体の上下の余白を含む）ので、
  // 実際に墨が乗る高さ（measureText の actualBoundingBox）まで詰める。見えていない（消えた・隠れた）文字は数えない
  const _range = document.createRange(), _ink = new Map(), _pen = document.createElement('canvas').getContext('2d');
  function inkOf(node) {                                              // その字の墨が、行の箱の高さのどこからどこまでに乗るか（0 = 上端、1 = 下端）
    const cs = getComputedStyle(node.parentElement), text = cs.textTransform === 'uppercase' ? node.nodeValue.toUpperCase() : node.nodeValue;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, key = font + '|' + text;
    let v = _ink.get(key);
    if (!v) {
      _pen.font = font;
      const m = _pen.measureText(text), h = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent;
      v = h > 0 && m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0
        ? [(m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) / h, (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) / h] : [0, 1];
      if (_ink.size > 400) _ink.clear();
      if (!document.fonts || document.fonts.status === 'loaded') _ink.set(key, v);     // 書体を読み込んでいる途中の値は覚えない
    }
    return v;
  }
  function textRects() {
    const c = canvas.getBoundingClientRect(), out = [], M = Math.max(12, c.height * 0.02);
    if (c.width < 1 || c.height < 1) return out;
    for (const el of document.querySelectorAll(canvas.dataset.clear)) {
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true })) continue;
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.nodeValue.trim()) continue;
        const [i0, i1] = inkOf(n);
        _range.selectNodeContents(n);
        for (const r of _range.getClientRects()) {
          if (r.width < 1 || r.height < 1) continue;
          const t = r.top + r.height * i0, b = r.top + r.height * i1;
          out.push([(r.left - M - c.left) / c.width * 2 - 1, 1 - (b + M - c.top) / c.height * 2, (r.right + M - c.left) / c.width * 2 - 1, 1 - (t - M - c.top) / c.height * 2]);
        }
      }
    }
    return out;
  }
  // 大波の置き方（横長 / 縦長の画面）: 艇の後ろへ back、右へ side、大きさ scale。sink は足元を海面の下へ沈める深さ
  // （うねりの谷でも底が見えない深さ）。camDist・camY は、止まっているときのカメラの位置（下のカメラの式で、スクロール0・揺れ0のとき）。
  // 大波の「原画どおりに見える視点」をそこに合わせるので、止まっているときは原画のまま、カメラが動くと立体として見える
  const WAVE_PLACE = {
    wide: { back: 30, side: -2.25, scale: 0.97, sink: 2.1, camDist: 16, camY: 1.9 },
    narrow: { back: 34, side: 5.5, scale: 0.84, sink: 2.0, camDist: 20, camY: 4.1 },
  };
  const fuji = makeFuji();
  scene.add(fuji);

  // ---- 見た目の切り替え（版画 ⇄ 実写）。実写風の部品は live3d.js。形と動きは共通で、材質だけが替わる。
  // 実写風の部品は最初の表示には要らないので、切り替える少し前（または初めて切り替えるとき）に作る ----
  let kit = null, liveOcean = null, liveFuji = null, lookMode = 'print';
  let liveLevel = 0, liveFrames = 0, slowSum = 0, slowN = 0, guard = true, userChose = false, skipSample = false;
  const softDot = plainDot(), inkDot = spray.material.map;
  function attachLiveWave() {
    const g = greatWave.userData;
    if (!kit || !g.wave || g.live) return;
    try { g.live = kit.makeWave(g.wave); g.mist = kit.makeSpray(g.wave); greatWave.add(g.mist); } catch (e) { console.warn('live wave', e); }
  }
  function ensureLive() {
    if (kit) return true;
    try {
      kit = makeLiveKit(renderer, { waves: WAVES, sunDir: LIVE_SUN, keyDir: LIVE_KEY, mobile: isMobile });
      liveOcean = kit.makeOcean(); liveFuji = kit.makeFuji(fuji.children[0].geometry);
      liveOcean.renderOrder = 2;
      liveOcean.visible = kit.sky.visible = liveFuji.visible = false;
      scene.add(kit.sky, liveOcean, liveFuji);
      attachLiveWave();
    } catch (e) { console.warn('live look', e); kit = null; }   // 実写風が作れない端末では版画のまま
    return !!kit;
  }
  function applyLook() {
    if (lookMode === 'live' && !ensureLive()) lookMode = 'print';
    const live = lookMode === 'live';
    printSky.visible = ocean.visible = fuji.visible = !live;
    if (kit) kit.sky.visible = liveOcean.visible = liveFuji.visible = live;
    hemi.color.set(live ? '#b4c0d4' : '#ffffff'); hemi.groundColor.set(live ? '#1c2f49' : '#9fb4cf'); hemi.intensity = live ? 1.0 : 1.4;
    sun.color.set(live ? '#ffd7a6' : '#ffffff'); sun.intensity = live ? 3.4 : 2.2;
    sun.position.copy(live ? LIVE_KEY : SUN_DIR).multiplyScalar(50);
    spray.material.map = live ? softDot : inkDot;
    const gwl = greatWave.userData;
    if (gwl.live) gwl.live.setLive(live);
    if (gwl.spray) gwl.spray.visible = !live;
    if (gwl.fx) gwl.fx.userData.setOn(!live);
    if (gwl.mist) gwl.mist.visible = live;
    const lk = boat.userData.looks;
    if (lk) {
      lk.swap.forEach(([m, a, b]) => { m.material = live ? b : a; });
      lk.printOnly.forEach((o) => { o.visible = !live; });
    }
    if (canvas.parentElement) canvas.parentElement.classList.toggle('live', live);
  }
  // 見た目に合った描く細かさにする（見た目を切り替えたときと、重さの見張りが1段下げたとき）
  function applyRatio() {
    const pr = lookMode === 'live' ? PR_LIVE[liveLevel] : PR_PRINT;
    if (renderer.getPixelRatio() !== pr) { renderer.setPixelRatio(pr); resize(); }
    liveFrames = slowSum = slowN = 0;
  }
  // 白い光: 版画の画面がいったん真っ白に光り、同じ構図の実写に変わる。光は文字の上までかぶせる
  const flash = document.createElement('div');
  flash.setAttribute('aria-hidden', 'true');
  flash.style.cssText = 'position:absolute;inset:0;z-index:4;background:#fff;opacity:0;pointer-events:none';
  if (canvas.parentElement) canvas.parentElement.appendChild(flash);
  let switching = false, swapped = false, shown = 0, swapAt = 0, auto = canvas.dataset.auto !== 'off', warmed = false;
  const fadeOut = () => {
    if (!switching) return;
    flash.style.transition = 'opacity .9s cubic-bezier(.2, .6, .3, 1)'; flash.style.opacity = '0';
    switching = swapped = false;
  };
  const AUTO_MS = +canvas.dataset.autoMs || 6500;
  function setLook(v, instant) {
    const to = v === 'live' ? 'live' : 'print';
    if (to === lookMode || switching) return;
    const done = () => { lookMode = to; applyLook(); applyRatio(); onLook && onLook(lookMode); };
    if (instant || reduce || first || !state.visible || !state.running) { done(); return; }
    switching = true;
    flash.style.transition = 'opacity .5s cubic-bezier(.55, 0, .85, .4)'; flash.style.opacity = '1';
    // 真っ白になってから中身を入れ替える。実写風の部品をここで初めて作る端末では少し時間がかかるが、白い光に隠れて見えない。
    // 白い光は、新しい見た目で実際に数コマ描けてから引かせる（frame の中）。描画が止まっているときも白いままにはしない
    setTimeout(() => {
      done();
      swapped = true; shown = 0; swapAt = performance.now();
      setTimeout(fadeOut, 4000);
    }, 520);
  }
  // 実写風の部品とシェーダーを、切り替えの前に用意しておく。シェーダーを裏で組み立てられるブラウザ（Chrome・Edge など）だけ。
  // それ以外では用意のあいだ画面が止まってしまうので、前もっては作らず、白い光で画面が隠れているあいだに作る
  const canWarm = renderer.extensions.has('KHR_parallel_shader_compile');
  function prewarm(time) {
    if (warmed) return;
    warmed = true;
    if (!canWarm || !ensureLive()) return;
    const keep = lookMode;
    lookMode = 'live'; applyLook(); kit.update(time);
    renderer.compileAsync(scene, camera).catch(() => {});
    lookMode = keep; applyLook();
  }
  {
    const want = canvas.dataset.look || new URLSearchParams(location.hash.slice(1)).get('look');
    if (want === 'live') { auto = false; userChose = true; lookMode = 'live'; }
    applyLook(); applyRatio();
  }

  const BOAT_YAW = -1.45;
  const state = { mx: 0, my: 0, scroll: 0, running: true, visible: true };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 58 : 42;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);
  addEventListener('pointermove', (e) => {
    state.mx = e.clientX / innerWidth - 0.5;
    state.my = e.clientY / innerHeight - 0.5;
  }, { passive: true });
  new IntersectionObserver(([en]) => { state.visible = en.isIntersecting; skipSample = true; }).observe(canvas);
  document.addEventListener('visibilitychange', () => { state.running = !document.hidden; skipSample = true; });

  const fwd = new Vector3(), tmp = new Vector3(), look = new Vector3(), UP = new Vector3(0, 1, 0);
  const BASE = VIEW_BASE;
  const bd = new Vector3(Math.sin(BASE), 0, Math.cos(BASE));
  const br = new Vector3(Math.cos(BASE), 0, -Math.sin(BASE));
  let t = 0, last = performance.now(), first = true, camFloor = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    if (!loaded || !waveDone) { last = now; return; }
    if (!first && (!state.running || !state.visible)) { last = now; return; }
    if (first) introStart = now;
    const rawDt = (now - last) / 1000;
    const dt = Math.min(rawDt, 0.05);
    last = now;
    if (!reduce) t += dt;
    const time = t + 4.0;
    const narrow = camera.aspect < 0.8;

    const speed = 3.2;
    const travel = (time * speed) % 5000;
    const bx = travel * Math.cos(BOAT_YAW), bz = -travel * Math.sin(BOAT_YAW);
    ocean.material.uniforms.uTime.value = time;
    ocean.material.uniforms.uOffset.value.set(bx, bz);
    const hAt = (lx, lz) => {
      const wx = lx * Math.cos(BOAT_YAW) + lz * Math.sin(BOAT_YAW);
      const wz = -lx * Math.sin(BOAT_YAW) + lz * Math.cos(BOAT_YAW);
      return waveHeight(wx + bx, wz + bz, time);
    };
    const hb = hAt(2.0, 0), hs = hAt(-2.0, 0), hp = hAt(0, 0.6), hst = hAt(0, -0.6), hc = hAt(0, 0);
    boat.position.y = MathUtils.lerp(boat.position.y, hc * 0.9 - 0.12, 0.25);
    const pitch = Math.atan2(hb - hs, 4.0);
    const roll = Math.atan2(hp - hst, 1.2) * 0.5;
    // 突風: ときどき大きく傾いて波しぶきが増える
    const gust = reduce ? 0 : Math.pow(Math.max(0, Math.sin(time * 0.21 + 1.3)), 6);
    const heel = 0.22 + Math.sin(time * 0.7) * 0.05 + gust * 0.14;
    boat.rotation.set(0, 0, 0);
    boat.rotateY(BOAT_YAW);
    boat.rotateZ(pitch);
    boat.rotateX(heel + roll);

    const { boomPivot, main, jibPivot, jib, dinghy } = boat.userData;
    if (dinghy) {
      // ブームと帆が一緒に開き、メインシートが付いていく。帆は後ろの縁ほど大きくはためく
      dinghy.setBoom(0.32 - gust * 0.08);
      if (!reduce) dinghy.flutter(time, 0.012);
    } else if (main) {
      boomPivot.rotation.y = 0.32 - gust * 0.08;
      jibPivot.rotation.y = 0.2;
      shapeSail(main, time, 0.12, reduce ? 0 : 0.012);
      shapeSail(jib, time + 1, 0.15, reduce ? 0 : 0.02);
    }

    const sp = spray.userData;
    if (!reduce && hb > hc - 0.05) {
      for (let k = 0; k < (isMobile ? 3 : 5) + Math.round(gust * 8); k++) {
        const i = sp.next = (sp.next + 1) % sp.N;
        tmp.set(boat.userData.bowX || 2.1, 0.15, (Math.random() - 0.5) * 0.6);
        boat.localToWorld(tmp);
        sp.p.set([tmp.x, tmp.y, tmp.z], i * 3);
        fwd.set(Math.random() * 1.5 - 0.3, 1.6 + Math.random() * 2.2, (Math.random() - 0.5) * 3.0).applyAxisAngle(UP, BOAT_YAW);
        sp.vel.set([fwd.x, fwd.y, fwd.z], i * 3);
        sp.life[i] = 1;
      }
    }
    for (let i = 0; i < sp.N; i++) {
      if (sp.life[i] <= 0) { sp.p[i * 3 + 1] = -99; continue; }
      sp.life[i] -= dt * 1.4;
      sp.vel[i * 3 + 1] -= 6.5 * dt;
      sp.p[i * 3] += sp.vel[i * 3] * dt - speed * Math.cos(BOAT_YAW) * dt;
      sp.p[i * 3 + 1] += sp.vel[i * 3 + 1] * dt;
      sp.p[i * 3 + 2] += sp.vel[i * 3 + 2] * dt + speed * Math.sin(BOAT_YAW) * dt;
    }
    spray.geometry.attributes.position.needsUpdate = true;

    // 大波は艇の後ろ右手、富士山は波の谷間の向こう。大波は回さずに据え置く（正面が、止まっているときのカメラを向く）
    const wp = narrow ? WAVE_PLACE.narrow : WAVE_PLACE.wide, gw = greatWave.userData;
    greatWave.position.copy(bd).multiplyScalar(-wp.back).addScaledVector(br, wp.side);
    greatWave.position.y = -wp.sink;
    greatWave.scale.setScalar(wp.scale);
    const rx = bd.x * wp.camDist - greatWave.position.x, rz = bd.z * wp.camDist - greatWave.position.z;
    greatWave.rotation.y = Math.atan2(rx, rz);
    if (gw.wave) {
      gw.wave.userData.uniforms.uCanon.value.set(0, (wp.camY + wp.sink) / wp.scale, Math.hypot(rx, rz) / wp.scale);
      gw.wave.userData.update(time, reduce);
      gw.spray.userData.update(time, reduce);
      gw.fx.userData.setView(renderer.domElement.height, camera.fov, wp.sink / wp.scale);
      gw.fx.userData.update(time, reduce);
    }
    fuji.position.copy(bd).multiplyScalar(-190).addScaledVector(br, narrow ? -18 : -40);
    fuji.position.y = 2;
    // 登場が終わって少ししたら、白い光とともに実写へ（1回だけ。利用者が自分で切り替えたあとは勝手に変えない）
    if (!first && !reduce && now - introStart > 3700) prewarm(time);
    if (auto && !first && !reduce && lookMode === 'print' && now - introStart > AUTO_MS) { auto = false; setLook('live'); }
    if (lookMode === 'live') {
      kit.update(time);
      if (gw.live) gw.live.update();
      if (gw.mist) gw.mist.userData.setView(renderer.domElement.height, camera.fov, wp.sink / wp.scale);
      // 富士は原画と同じく、波の谷間（えぐれた波面と、垂れ下がる波頭のあいだ）の遠くに小さく見せる
      liveFuji.position.copy(bd).multiplyScalar(-190).addScaledVector(br, narrow ? -18 : 20);
      liveFuji.position.y = 1.5; liveFuji.scale.set(0.22, 0.8, 0.22);
      const u = liveOcean.material.uniforms, th = greatWave.rotation.y;
      u.uOffset.value.set(bx, bz);
      u.uBoatDir.value.set(Math.cos(BOAT_YAW), -Math.sin(BOAT_YAW));
      u.uGW.value.set(greatWave.position.x, greatWave.position.z);
      u.uGWDir.value.set(Math.cos(th), -Math.sin(th));
      u.uGWHalf.value = 16.9 * wp.scale;
    }

    // カモメ: 艇の後ろ上空をゆっくり旋回
    gulls.position.copy(bd).multiplyScalar(-12);
    gulls.children.forEach((g) => {
      const u = g.userData, a = time * u.sp + u.off;
      g.position.set(Math.cos(a) * u.r, u.h + Math.sin(time * 0.6 + u.phase) * 1.2, Math.sin(a) * u.r * 0.5);
      g.rotation.set(0, -a - Math.PI / 2, Math.sin(a) * 0.25);
      g.scale.set(1.6, 1.6 * Math.sin(time * 5 + u.phase) * (reduce ? 0 : 1) + (reduce ? 1 : 0), 1.6);
    });

    // 登場: 上空から海面へ降りてくる
    const ip = reduce ? 1 : MathUtils.clamp((now - introStart) / 3200, 0, 1);
    const ie = 1 - Math.pow(1 - ip, 3);

    // カメラ: ゆっくり回り込み＋マウスで少し動く。スクロール（GSAPから受け取る進み具合）で艇の真横まで低く寄る
    const s = state.scroll;
    const e = s * s * (3 - 2 * s);
    const ang = BASE + Math.sin(time * 0.08) * 0.1 + state.mx * 0.18 + e * 1.8;
    const dist = MathUtils.lerp(narrow ? 20 : 16, narrow ? 10 : 7.5, e);
    const ang2 = ang - (1 - ie) * 0.9;
    const dist2 = dist * (1 + (1 - ie) * 1.4);
    const cx = Math.sin(ang2) * dist2, cz = Math.cos(ang2) * dist2;
    // 波の下にカメラが潜らないよう、その場所の波の高さより必ず上に置く
    camFloor = MathUtils.lerp(camFloor, waveHeight(cx + bx, cz + bz, time) + 1.5, 0.12);
    const cy = MathUtils.lerp(1.5 + (narrow ? 2.6 : 0), 1.7, e) - state.my * (1 - e);
    camera.position.set(cx, Math.max(cy, camFloor) + (1 - ie) * 22, cz);
    const right = tmp.set(Math.cos(ang2), 0, -Math.sin(ang2));
    look.set(0, MathUtils.lerp(narrow ? 7.0 : 4.0, 2.3, e), 0).addScaledVector(right, MathUtils.lerp(narrow ? 0 : -4.6 * Math.min(camera.aspect / 1.6, 1.2), 0, e));
    camera.lookAt(look);

    renderer.render(scene, camera);
    if (lookMode === 'live' && kit.finish) kit.finish.render();
    if (swapped && ++shown >= 3 && now - swapAt >= 180) fadeOut();
    // 重さの見張り: 実写風で1コマ45ミリ秒（毎秒22コマ）より遅い状態が続いたら、描く細かさを1段下げる。いちばん下でも遅ければ、
    // 自動で切り替わった場合に限って版画へ戻す（利用者が自分で「実写」を選んだときは戻さない）。切り替え直後の10コマは準備で遅いので
    // 数えない。タブを離れていた・画面の外にあったあとの最初の1コマも、止まっていた時間が入るので数えない
    if (lookMode === 'live' && guard && !switching && !first) {
      if (skipSample) skipSample = false;
      else if (++liveFrames > 10) { slowSum += Math.min(rawDt, 0.3); slowN++; }
      if (slowN >= 30) {
        const slow = slowSum / slowN > 0.045;
        slowSum = slowN = 0;
        if (slow && liveLevel < PR_LIVE.length - 1) { liveLevel++; applyRatio(); }
        else if (slow && !userChose) { guard = false; setLook('print', true); }
        else if (slow) guard = false;
      }
    }
    if (first) { first = false; onReady && onReady(); }
  }
  requestAnimationFrame(frame);
  return {
    renderer, setProgress: (p) => { state.scroll = MathUtils.clamp(p, 0, 1); },
    setLook: (v, instant) => { auto = false; userChose = true; setLook(v, instant); }, getLook: () => lookMode,
  };
}
