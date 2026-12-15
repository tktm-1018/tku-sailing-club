// トップ画面の3Dシーン（浮世絵風：藍・墨・白の平塗りで描く海・大波・富士山・470級ヨット）
// ビルド: npx esbuild src/hero3d.js --bundle --minify --format=esm --outfile=js/hero3d.min.js
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, Fog, Vector2, Vector3, Vector4, Group, Mesh,
  PlaneGeometry, SphereGeometry, CylinderGeometry, BoxGeometry, BufferGeometry,
  BufferAttribute, ShaderMaterial, MeshToonMaterial, MeshBasicMaterial, DoubleSide, BackSide,
  HemisphereLight, DirectionalLight, Points, PointsMaterial, CanvasTexture, DataTexture,
  RedFormat, NearestFilter, SRGBColorSpace, NoToneMapping, CatmullRomCurve3, MathUtils
} from 'three';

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
    return d > uHi ? light : (d > uLo ? mid : dark);
  }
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
      void main() {
        vec2 q = vWorld.xz + uOffset;
        float dist = length(vWorld.xz - cameraPosition.xz);
        vec3 col = toon3(vNormal, uSun, uDeep, uAi, uLight);
        // 彫りの線（波の等高線）
        float h = vHeight + 0.15 * sin(q.x * 0.9 + q.y * 0.6);
        float lines = abs(fract(h * 2.2) - 0.5);
        float near = 1.0 - smoothstep(18.0, 45.0, dist);
        col = mix(col, uDeep, step(lines, 0.03) * 0.6 * near);
        // 波頭の白いしぶき（ギザギザの縁）＋墨の縁取り
        float edge = 0.95 + 0.18 * sin(q.x * 3.1 + q.y * 2.3) + 0.1 * sin(q.x * 7.3 - q.y * 5.1 + uTime);
        col = mix(col, uSumi, step(edge - 0.08, vHeight) * near);
        col = mix(col, uWhite, step(edge, vHeight));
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
        col = mix(col, uPale, smoothstep(0.18, 0.32, h) * 0.55);
        col = mix(col, uAi, smoothstep(0.32, 0.6, h));
        // たなびく雲（平らな帯）
        float az = atan(d.x, d.z);
        float band = sin(az * 3.0 + 1.3) * 0.5 + sin(az * 7.0) * 0.2;
        float c1 = step(abs(h - 0.13 - band * 0.025), 0.012 + 0.01 * sin(az * 11.0));
        float c2 = step(abs(h - 0.22 - band * 0.03), 0.009 + 0.008 * sin(az * 9.0 + 2.0));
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

// ---- 大波: 断面の曲線を横に伸ばし、波頭を白い爪のように描く ----
function makeGreatWave() {
  const prof = new CatmullRomCurve3([
    [-16, -2], [-10, 2.5], [-5, 7.5], [-1.5, 11.5], [2, 13.5], [5.5, 13], [8, 11],
    [8.8, 8.6], [7.6, 6.8], [5.8, 6.4],
  ].map(([z, y]) => new Vector3(0, y, z)));
  const NT = 70, NX = 60, W = 40;
  const pts = prof.getPoints(NT);
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const u = i / NX;
    const x = (u - 0.5) * W;
    const env = Math.max(Math.exp(-Math.pow(x / 11, 2)), 0.08);
    for (let j = 0; j <= NT; j++) {
      const p = pts[j];
      // 端に行くほど低く、巻きも弱くする
      const z = MathUtils.lerp(pts[0].z + (p.z - pts[0].z) * 0.55, p.z, env);
      pos.push(x, p.y * env, z);
      uv.push(u, j / NT);
    }
  }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NT; j++) {
    const a = i * (NT + 1) + j, b = a + NT + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new ShaderMaterial({
    side: DoubleSide,
    uniforms: {
      uTime: { value: 0 }, uSun: { value: SUN_DIR }, uHi: { value: 0.6 }, uLo: { value: 0.1 },
      uDeep: { value: C.aiDeep }, uAi: { value: C.ai }, uLight: { value: C.aiLight },
      uWhite: { value: C.white }, uSumi: { value: C.sumi },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vN;
      void main() {
        vUv = uv;
        vN = normalMatrix * normal;
        vec3 p = position;
        p.y += sin(uTime * 0.6 + p.x * 0.15) * 0.25 * uv.y;
        p.z += sin(uTime * 0.5 + p.x * 0.2) * 0.35 * uv.y * uv.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      ${TOON}
      uniform float uTime;
      uniform vec3 uSun, uDeep, uAi, uLight, uWhite, uSumi;
      varying vec2 vUv;
      varying vec3 vN;
      void main() {
        float fadeX = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        if (fadeX < 0.02) discard;
        vec3 n = gl_FrontFacing ? vN : -vN;
        vec3 col = toon3(n, (viewMatrix * vec4(uSun, 0.0)).xyz, uDeep, uAi, uLight);
        // 波の筋（版木の彫り）
        float s = abs(fract(vUv.y * 16.0 + vUv.x * 2.0) - 0.5);
        col = mix(col, uWhite, step(s, 0.06) * smoothstep(0.35, 0.65, vUv.y) * 0.85);
        col = mix(col, uDeep, step(s, 0.03) * (1.0 - smoothstep(0.3, 0.5, vUv.y)) * 0.6);
        // 波頭：爪のようなギザギザの白
        float claw = 0.74 + 0.07 * abs(sin(vUv.x * 95.0)) + 0.04 * sin(vUv.x * 23.0 + uTime * 0.8);
        col = mix(col, uSumi, step(claw - 0.018, vUv.y));
        col = mix(col, uWhite, step(claw, vUv.y));
        col *= 0.96 + 0.06 * grain(floor(gl_FragCoord.xy / 2.0));
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const wave = new Mesh(geo, mat);

  // 波頭から舞うしぶき（白い粒）
  const N = 140, sp = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const x = (Math.random() - 0.5) * 18;
    const env = Math.exp(-Math.pow(x / 11, 2));
    sp.set([x, (12 + Math.random() * 3.5) * env, (6 + Math.random() * 5) * env], i * 3);
  }
  const g2 = new BufferGeometry();
  g2.setAttribute('position', new BufferAttribute(sp, 3));
  const spray = new Points(g2, new PointsMaterial({ size: 0.55, map: dotTexture(), transparent: true, depthWrite: false, alphaTest: 0.4 }));
  const g = new Group();
  g.add(wave, spray);
  g.userData = { mat };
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
      void main() {
        float a = atan(vP.x, vP.z);
        float snow = 3.0 + 1.6 * abs(sin(a * 9.0)) + 0.6 * sin(a * 23.0);
        vec3 col = mix(uDeep, uAi, smoothstep(-7.0, 4.0, vP.y));
        col = mix(col, uSumi, step(snow - 0.35, vP.y));
        col = mix(col, uWhite, step(snow, vP.y));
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

// ---- 艇体: 断面をつないで作る（全長4.7m＝470級） ----
function makeHull() {
  const L = 4.7, B = 0.84, D = 0.42;
  const NS = 40, NC = 18;
  const pos = [], idx = [];
  const sheer = (s) => 0.38 + 0.12 * Math.pow(s, 2.5);
  for (let i = 0; i <= NS; i++) {
    const s = i / NS;
    const x = -L / 2 + s * L;
    const b = B * Math.pow(Math.max(1 - Math.pow(s, 2.4), 0), 0.75) * (0.82 + 0.18 * Math.sin(Math.PI * Math.min(s / 0.45, 1) / 2));
    const keel = -D * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(s * 1.1, 1))) + 0.28 * Math.pow(s, 3);
    const top = sheer(s);
    for (let j = 0; j <= NC; j++) {
      const th = (j / NC) * Math.PI;
      const t = Math.pow(Math.sin(th), 0.55);
      pos.push(x, top + (keel - top) * t, b * Math.cos(th));
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NC; j++) {
    const a = i * (NC + 1) + j, b = a + NC + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const hull = new BufferGeometry();
  hull.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  hull.setIndex(idx);
  hull.computeVertexNormals();

  const dp = [], di = [];
  for (let i = 0; i <= NS; i++) {
    const p0 = i * (NC + 1), p1 = p0 + NC;
    dp.push(pos[p0 * 3], pos[p0 * 3 + 1], pos[p0 * 3 + 2], pos[p1 * 3], pos[p1 * 3 + 1], pos[p1 * 3 + 2]);
  }
  for (let i = 0; i < NS; i++) { const a = i * 2; di.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const deck = new BufferGeometry();
  deck.setAttribute('position', new BufferAttribute(new Float32Array(dp), 3));
  deck.setIndex(di);
  deck.computeVertexNormals();

  const g = new Group();
  const hullMesh = new Mesh(hull, toon(C.white, { side: DoubleSide }));
  g.add(hullMesh, outlineOf(hullMesh, 0.03));
  const deckMesh = new Mesh(deck, toon(C.aiPale, { side: DoubleSide }));
  deckMesh.position.y = 0.002;
  g.add(deckMesh);
  const stripe = new Mesh(new BoxGeometry(4.2, 0.06, 0.86), new MeshBasicMaterial({ color: C.ai }));
  stripe.position.set(-0.15, 0.3, 0);
  stripe.scale.z = 1.01;
  g.add(stripe);
  return g;
}

// ---- 帆 ----
function makeSail(width, height, texture) {
  const geo = new PlaneGeometry(1, 1, 12, 20);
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
  c.width = 256; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#fbf8ef'; x.fillRect(0, 0, 256, 512);
  // 縫い目と墨の縁取り（ラフ・リーチ・フット）
  x.strokeStyle = 'rgba(21,23,27,0.25)'; x.lineWidth = 2;
  for (let y = 40; y < 512; y += 46) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y + 10); x.stroke(); }
  x.strokeStyle = '#15171b'; x.lineWidth = 10;
  x.beginPath(); x.moveTo(3, 0); x.lineTo(3, 512); x.moveTo(253, 0); x.lineTo(253, 512); x.moveTo(0, 507); x.lineTo(256, 507); x.stroke();
  if (label) {
    x.fillStyle = '#1d3f75'; x.font = '900 56px "Shippori Mincho B1", serif'; x.textAlign = 'center';
    x.fillText(label, 100, 200);
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeBoat() {
  const boat = new Group();
  boat.add(makeHull());
  const sumi = new MeshBasicMaterial({ color: C.sumi });
  const mastH = 6.8;
  const mast = new Mesh(new CylinderGeometry(0.04, 0.055, mastH, 8), sumi);
  mast.position.set(0.55, 0.4 + mastH / 2, 0);
  boat.add(mast);

  const boomPivot = new Group();
  boomPivot.position.set(0.55, 1.25, 0);
  const boom = new Mesh(new CylinderGeometry(0.035, 0.035, 2.6, 8), sumi);
  boom.rotation.z = Math.PI / 2;
  boom.position.x = -1.3;
  boomPivot.add(boom);
  const main = makeSail(2.55, 5.6, sailTexture('TKU'));
  main.position.set(0, 0.04, 0);
  boomPivot.add(main);
  boat.add(boomPivot);

  const jibPivot = new Group();
  jibPivot.position.set(2.25, 0.5, 0);
  const jib = makeSail(1.55, 4.2, sailTexture());
  jib.rotation.z = 0.36;
  jibPivot.add(jib);
  boat.add(jibPivot);

  // 乗員2人（藍と墨）
  [[-0.9, C.ai], [0.0, C.sumi]].forEach(([x, col]) => {
    const p = new Group();
    const body = new Mesh(new CylinderGeometry(0.16, 0.18, 0.6, 8), toon(col));
    body.position.y = 0.3;
    const head = new Mesh(new SphereGeometry(0.12, 12, 8), toon(C.sumi));
    head.position.y = 0.72;
    p.add(body, head, outlineOf(body, 0.025));
    p.position.set(x, 0.45, -0.78);
    p.rotation.x = -0.9;
    boat.add(p);
  });

  boat.userData = { boomPivot, main, jibPivot, jib };
  return boat;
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
  renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 1.75));
  renderer.toneMapping = NoToneMapping;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = C.paper;
  scene.fog = new Fog(C.paper, 120, 380);
  const camera = new PerspectiveCamera(42, 1, 0.1, 900);

  scene.add(makeSky());
  const ocean = makeOcean(isMobile ? 180 : 300);
  scene.add(ocean);
  scene.add(new HemisphereLight('#ffffff', '#9fb4cf', 1.4));
  const sun = new DirectionalLight('#ffffff', 2.2);
  sun.position.copy(SUN_DIR).multiplyScalar(50);
  scene.add(sun);

  const boat = makeBoat();
  scene.add(boat);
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
  let t = 0, last = performance.now(), first = true;

  function frame(now) {
    requestAnimationFrame(frame);
    if (!first && (!state.running || !state.visible)) { last = now; return; }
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
    greatWave.userData.mat.uniforms.uTime.value = time;
    const hAt = (lx, lz) => {
      const wx = lx * Math.cos(BOAT_YAW) + lz * Math.sin(BOAT_YAW);
      const wz = -lx * Math.sin(BOAT_YAW) + lz * Math.cos(BOAT_YAW);
      return waveHeight(wx + bx, wz + bz, time);
    };
    const hb = hAt(2.0, 0), hs = hAt(-2.0, 0), hp = hAt(0, 0.6), hst = hAt(0, -0.6), hc = hAt(0, 0);
    boat.position.y = MathUtils.lerp(boat.position.y, hc * 0.9 - 0.12, 0.25);
    const pitch = Math.atan2(hb - hs, 4.0);
    const roll = Math.atan2(hp - hst, 1.2) * 0.5;
    const heel = 0.42 + Math.sin(time * 0.7) * 0.06;
    boat.rotation.set(0, 0, 0);
    boat.rotateY(BOAT_YAW);
    boat.rotateZ(pitch);
    boat.rotateX(heel + roll);

    const { boomPivot, main, jibPivot, jib } = boat.userData;
    boomPivot.rotation.y = 0.32;
    jibPivot.rotation.y = 0.2;
    shapeSail(main, time, 0.12, reduce ? 0 : 0.012);
    shapeSail(jib, time + 1, 0.15, reduce ? 0 : 0.02);

    const sp = spray.userData;
    if (!reduce && hb > hc - 0.05) {
      for (let k = 0; k < (isMobile ? 3 : 5); k++) {
        const i = sp.next = (sp.next + 1) % sp.N;
        tmp.set(2.1, 0.15, (Math.random() - 0.5) * 0.6);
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
    greatWave.position.copy(bd).multiplyScalar(narrow ? -40 : -30).addScaledVector(br, narrow ? 10 : 5);
    greatWave.position.y = -1.2;
    greatWave.rotation.y = BASE + 0.35;
    fuji.position.copy(bd).multiplyScalar(-190).addScaledVector(br, narrow ? -18 : -40);
    fuji.position.y = 2;

    // カメラ: ゆっくり回り込み＋マウスで少し動く。スクロール（GSAPから受け取る進み具合）で艇の真横まで低く寄る
    const s = state.scroll;
    const e = s * s * (3 - 2 * s);
    const ang = BASE + Math.sin(time * 0.08) * 0.1 + state.mx * 0.18 + e * 0.9;
    const dist = MathUtils.lerp(narrow ? 21 : 16, narrow ? 10 : 7.5, e);
    camera.position.set(Math.sin(ang) * dist, MathUtils.lerp(1.5 + (narrow ? 0.8 : 0), 0.7, e) - state.my * (1 - e), Math.cos(ang) * dist);
    const right = tmp.set(Math.cos(ang), 0, -Math.sin(ang));
    look.set(0, MathUtils.lerp(narrow ? 6.4 : 4.0, 2.6, e), 0).addScaledVector(right, MathUtils.lerp(narrow ? 0 : -4.6 * Math.min(camera.aspect / 1.6, 1.2), 0, e));
    camera.lookAt(look);

    renderer.render(scene, camera);
    if (first) { first = false; onReady && onReady(); }
  }
  requestAnimationFrame(frame);
  return { renderer, setProgress: (p) => { state.scroll = MathUtils.clamp(p, 0, 1); } };
}
