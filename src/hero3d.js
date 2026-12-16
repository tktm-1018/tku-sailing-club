// トップ画面の3Dシーン（浮世絵風：藍・墨・白の平塗りで描く海・大波・富士山・470級ヨット）
// ビルド: npx esbuild src/hero3d.js --bundle --minify --format=esm --outfile=js/hero3d.min.js
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Vector2, Vector3, Vector4, Group, Mesh,
  PlaneGeometry, SphereGeometry, CylinderGeometry, BoxGeometry, BufferGeometry,
  BufferAttribute, TextureLoader, ShaderMaterial, MeshToonMaterial, MeshBasicMaterial, DoubleSide, BackSide,
  HemisphereLight, DirectionalLight, Points, PointsMaterial, CanvasTexture, DataTexture,
  RedFormat, NearestFilter, SRGBColorSpace, NoToneMapping, CatmullRomCurve3, MathUtils
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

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

// ---- 大波: 北斎「神奈川沖浪裏」（1831年頃・パブリックドメイン）の波を版の5色（墨・藍・縹・水色・白）に分けて切り抜いたもの ----
// 1枚の細かい板に貼り、波頭と手前の泡だけを前に反らせて立体にする（継ぎ目が出ないよう変形は連続した重みで）。
// 板はいつもカメラの方を向くので、どこから見ても原画の形のまま。爪は版木の線が揺らぐように小刻みに動かす
const GW = { w: 2046, h: 1426, rect: [8, 8, 2030, 1410] };
const GW_K = 30 / GW.w; // テクスチャ1pxあたりの大きさ
function plainDot() {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  x.fillStyle = '#f6f1e0'; x.beginPath(); x.arc(16, 16, 14, 0, Math.PI * 2); x.fill();
  return new CanvasTexture(c);
}
export function makeGreatWave() {
  const g = new Group();
  const [rx, ry, rw, rh] = GW.rect;
  const tex = new TextureLoader().load(new URL('media/ukiyoe/gw.png', document.baseURI).href);
  tex.colorSpace = SRGBColorSpace; tex.anisotropy = 8;
  // 細かい格子に貼り、頂点を「骨組み」で動かす（Blenderのジオメトリノードの変形と同じ考え方を頂点シェーダーで）
  const geo = new PlaneGeometry(1, 1, 150, 104);
  const mat = new ShaderMaterial({
    side: DoubleSide,
    uniforms: { map: { value: tex }, uTime: { value: 0 }, uMove: { value: 1 } },
    vertexShader: `
      uniform float uTime, uMove;
      varying vec2 vUv;
      vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
      void main() {
        vUv = uv;
        // テクスチャ上の位置（px、左上原点・下向きが+y）
        vec2 t = vec2(${rx}.0 + uv.x * ${rw}.0, ${ry}.0 + (1.0 - uv.y) * ${rh}.0);
        float T = uTime * uMove;
        float ph = T * 0.9;                       // 約7秒で1回うねる
        float surge = sin(ph);
        float hgt = 1.0 - smoothstep(150.0, 1400.0, t.y); // 上ほど大きく動く
        vec2 d = vec2(0.0);
        // 1. 波全体が持ち上がり、前へせり出す
        d.y -= hgt * hgt * 110.0 * (0.5 + 0.5 * surge);
        d.x += hgt * 80.0 * surge;
        // 2. 波頭の巻き込み：波の窪み（爪の下の空洞）の中心のまわりに回る
        vec2 C = vec2(1460.0, 840.0);
        vec2 r = t - C;
        float dist = length(r);
        float wc = smoothstep(1000.0, 1450.0, t.x) * (1.0 - smoothstep(700.0, 1150.0, t.y));
        float curl = wc * smoothstep(60.0, 600.0, dist);
        d += rot(r, curl * (0.1 + 0.14 * sin(ph - 0.6))) - r;
        // 3. 波の背を駆け上がる流れ
        d.y += hgt * (1.0 - wc) * 14.0 * sin(t.x * 0.012 + t.y * 0.004 - T * 3.0);
        // 4. 爪の先のふるえ（場所ごとに位相をずらす）
        float fin = wc * smoothstep(250.0, 700.0, dist);
        d += fin * 16.0 * vec2(sin(t.y * 0.05 + T * 4.0), cos(t.x * 0.045 + T * 3.3));
        // 5. 手前の泡の上下
        float wf = (1.0 - smoothstep(380.0, 760.0, t.x)) * smoothstep(650.0, 1050.0, t.y);
        d.y += wf * 18.0 * sin(T * 1.3 + t.x * 0.01);
        vec2 tp = t + d;
        vec3 p = vec3((tp.x - ${GW.w / 2}.0) * ${GW_K}, -(tp.y - ${GW.h / 2}.0) * ${GW_K}, 0.0);
        // 奥行き：波頭はカメラ側へ巻き出し、うねりに合わせて前後する（横から見ると立体）
        // 波の殻：空洞を中心に、波頭は手前、波の背は奥へ反らせて、横から見ても巻いた波の形にする
        float th = atan(r.y, r.x);
        float shell = cos(th + 0.3) * smoothstep(0.0, 700.0, dist);
        p.z = 5.0 * shell + curl * (1.2 + 0.9 * sin(ph - 0.6)) + wf * 6.5 + hgt * 0.7 * surge;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      ${TOON}
      uniform sampler2D map;
      uniform float uTime, uMove;
      varying vec2 vUv;
      void main() {
        // 線の揺らぎ（1秒に8コマ、手描きアニメのように）。波頭ほど強く
        float ts = floor(uTime * 8.0) * uMove;
        vec2 q = vUv * vec2(20.5, 14.3);
        float w = 0.35 + smoothstep(0.55, 0.9, vUv.x) * smoothstep(0.35, 0.75, vUv.y) * 1.2;
        vec2 n = vec2(sin(q.y * 9.0 + ts * 1.7) + sin(q.x * 13.0 - ts * 2.3), cos(q.x * 8.0 + ts * 1.3) + sin(q.y * 11.0 + ts * 2.9));
        vec4 c = texture2D(map, vUv + n * w * 0.0007 * uMove);
        if (c.a < 0.5) discard;
        vec3 col = c.rgb * (0.95 + 0.07 * grain(floor(gl_FragCoord.xy / 2.0)));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  g.add(new Mesh(geo, mat));

  // 波頭から散る白い粒（原画の「雪」のようなしぶき）
  const N = 160, sp = new Float32Array(N * 3), seed = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
  const g2 = new BufferGeometry();
  g2.setAttribute('position', new BufferAttribute(sp, 3));
  const spray = new Points(g2, new PointsMaterial({ size: 0.3, map: plainDot(), transparent: true, depthWrite: false, alphaTest: 0.4 }));
  spray.frustumCulled = false;
  g.add(spray);
  const T = (tx, ty) => [(tx - GW.w / 2) * GW_K, -(ty - GW.h / 2) * GW_K];
  g.userData = {
    update(time, reduce) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uMove.value = reduce ? 0 : 1;
      for (let i = 0; i < N; i++) {
        const a = seed[i * 4], b = seed[i * 4 + 1], c = seed[i * 4 + 2], d = seed[i * 4 + 3];
        const life = reduce ? a : (time * (0.12 + 0.08 * c) + a) % 1;
        const [sx, sy] = T(1450 + b * 560, 320 + d * 460);
        sp[i * 3] = sx + life * (1.5 + c * 2.0);
        sp[i * 3 + 1] = sy + life * 1.2 - life * life * 7.0;
        sp[i * 3 + 2] = 2.4 + (d - 0.5) * 1.5;
      }
      g2.attributes.position.needsUpdate = true;
    },
  };
  return g;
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
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = toon(C.white, { map, side: DoubleSide });
    o.parent.add(outlineOf(o, 0.0035));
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
  boat.userData = { bowX: 0.37 * AI_SCALE, boomPivot, main, jibPivot, jib };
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

export function initHero3D(canvas, { onReady } = {}) {
  const isMobile = matchMedia('(max-width: 768px)').matches;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    return null; // WebGLが使えない端末は静止画のまま
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.75 : 2));
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = C.paper;
  scene.fog = new Fog(C.paper, 120, 380);
  const camera = new PerspectiveCamera(42, 1, 0.1, 900);

  scene.add(makeSky());
  const ocean = makeOcean(isMobile ? 220 : 400);
  scene.add(ocean);
  scene.add(new HemisphereLight('#ffffff', '#9fb4cf', 1.4));
  const sun = new DirectionalLight('#ffffff', 2.2);
  sun.position.copy(SUN_DIR).multiplyScalar(50);
  scene.add(sun);

  // Blenderで作った470級を読み込んでから表示（読み込み中は写真のまま）
  const boat = new Group();
  scene.add(boat);
  let loaded = false, introStart = 0;
  const modelUrl = new URL(canvas.dataset.model || 'models/boat470.model.js', document.baseURI).href;
  modelTexUrl = modelUrl.replace(/\.model\.js$/, '.jpg');
  loadModel(modelUrl).then((model) => {
    const b = makeBoat(model);
    while (b.children.length) boat.add(b.children[0]);
    boat.userData = b.userData;
    loaded = true;
  }).catch((e) => { console.warn('boat model', e); loaded = true; }); // 艇が読めなくても海の3Dは出す
  const gulls = makeGulls(isMobile ? 4 : 7);
  scene.add(gulls);
  const spray = makeSpray();
  scene.add(spray);
  const greatWave = makeGreatWave();
  scene.add(greatWave);
  const fuji = makeFuji();
  scene.add(fuji);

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
  new IntersectionObserver(([en]) => { state.visible = en.isIntersecting; }).observe(canvas);
  document.addEventListener('visibilitychange', () => { state.running = !document.hidden; });

  const fwd = new Vector3(), tmp = new Vector3(), look = new Vector3(), UP = new Vector3(0, 1, 0);
  const BASE = 0.75;
  const bd = new Vector3(Math.sin(BASE), 0, Math.cos(BASE));
  const br = new Vector3(Math.cos(BASE), 0, -Math.sin(BASE));
  let t = 0, last = performance.now(), first = true, camFloor = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    if (!loaded) { last = now; return; }
    if (!first && (!state.running || !state.visible)) { last = now; return; }
    if (first) introStart = now;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!reduce) t += dt;
    const time = t + 4.0;
    const narrow = camera.aspect < 0.8;

    const speed = 3.2;
    const travel = (time * speed) % 5000;
    const bx = travel * Math.cos(BOAT_YAW), bz = -travel * Math.sin(BOAT_YAW);
    ocean.material.uniforms.uTime.value = time;
    ocean.material.uniforms.uOffset.value.set(bx, bz);
    greatWave.userData.update(time, reduce);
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

    const { boomPivot, main, jibPivot, jib } = boat.userData;
    if (main) {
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

    // 大波は艇の後ろ右手、富士山は波の谷間の向こう
    greatWave.position.copy(bd).multiplyScalar(narrow ? -34 : -30).addScaledVector(br, narrow ? 7 : -0.5);
    greatWave.scale.setScalar(narrow ? 0.8 : 0.95);
    greatWave.position.y = 6.4 * greatWave.scale.y - 0.9;
    fuji.position.copy(bd).multiplyScalar(-190).addScaledVector(br, narrow ? -18 : -40);
    fuji.position.y = 2;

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
    // 大波はいつもカメラの方を向く（どこから見ても原画の形のまま）
    greatWave.rotation.y = Math.atan2(camera.position.x - greatWave.position.x, camera.position.z - greatWave.position.z);

    renderer.render(scene, camera);
    if (first) { first = false; onReady && onReady(); }
  }
  requestAnimationFrame(frame);
  return { renderer, setProgress: (p) => { state.scroll = MathUtils.clamp(p, 0, 1); } };
}
