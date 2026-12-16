// 実写風（ライブアクション）の見た目。版画の画面が白く光ったあとに切り替わる側の空・海・大波・富士・しぶきをここで作る。
// 版画風（hero3d.js / wave3d.js の見た目）には手を入れず、同じ形・同じ動きに「実写の材質」をかぶせる作りにしてある。
// 手本: 北斎の版画を実写化した映像の見え方（暗い雲の右上から金色の光、濃い群青の水、白い泡の網目）。映像そのものは使っていない。
import {
  WebGLRenderTarget, ShaderMaterial, Mesh, Scene, OrthographicCamera, BufferGeometry, BufferAttribute, SphereGeometry,
  Vector2, Vector3, Vector4, Color, BackSide, RepeatWrapping, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter,
  RGBAFormat, UnsignedByteType, MeshStandardMaterial, DoubleSide, Points, Group, FramebufferTexture,
} from 'three';

// ---- 共通のGLSL ----
export const LIVE_GLSL = `
  const float PI = 3.14159265;
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
  float fbm3(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { v += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
  // フィルムのような明るさの丸め（ACES近似）
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  // 空の地図: 横 = 方位（1周）、縦 = 仰角（-12度〜90度）。色は平方根で入れてあるので、読んだら2乗する
  const float SKY_E0 = -0.2094, SKY_E1 = 1.5708;
  vec2 skyUv(vec3 d) { return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, (asin(clamp(d.y, -1.0, 1.0)) - SKY_E0) / (SKY_E1 - SKY_E0)); }
  vec3 skyDir(vec2 uv) { float az = (uv.x - 0.5) * 2.0 * PI, el = mix(SKY_E0, SKY_E1, uv.y); return vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)); }
`;
const SKY_READ = `
  uniform sampler2D tSky;
  vec3 skyAt(vec3 d, float lod) { vec3 c = textureLod(tSky, skyUv(d), lod).rgb; return c * c; }
`;

// 画面いっぱいの三角形1枚に描いて、テクスチャへ焼き込む
function makeBaker(renderer) {
  const scene = new Scene(), cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const mesh = new Mesh(geo, null); mesh.frustumCulled = false; scene.add(mesh);
  return (material, target, keep = false) => {
    const prev = renderer.getRenderTarget(), ac = renderer.autoClear;
    mesh.material = material;
    renderer.autoClear = !keep;
    renderer.setRenderTarget(target); renderer.render(scene, cam); renderer.setRenderTarget(prev);
    renderer.autoClear = ac;
  };
}
const BAKE_VERT = `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const target = (w, h, wrap, mips = true) => {
  const t = new WebGLRenderTarget(w, h, { format: RGBAFormat, type: UnsignedByteType, depthBuffer: false, stencilBuffer: false, generateMipmaps: mips,
    minFilter: mips ? LinearMipmapLinearFilter : LinearFilter, magFilter: LinearFilter });
  t.texture.wrapS = wrap[0]; t.texture.wrapT = wrap[1];
  return t;
};

// ---- 空: 嵐の雲と、右上から差す金色の光。空の球は画素ごとに描き（雲がなめらかに流れる）、同じ式を小さな地図にも焼いて、
// 海・大波・艇の映り込みと環境光で使い回す ----
const skyGLSL = (oct) => `
  uniform vec3 uSun; uniform float uSkyT;
  float fbmS(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < ${oct}; i++) { v += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return v; }
  float cloudDens(vec2 p) {
    vec2 w = vec2(fbm3(p * 0.7 + 3.1), fbm3(p * 0.7 + vec2(7.7, 1.3)));
    return fbmS(p * 0.55 + w * 0.9 + vec2(uSkyT * 0.012, 0.0)) * 0.74 + fbmS(p * 1.9 - w * 0.6 + vec2(-uSkyT * 0.02, 2.0)) * 0.34;
  }
  vec3 skyColor(vec3 d) {
    float e = max(d.y, 0.0), sd = max(dot(d, uSun), 0.0);
    float wide = pow(sd, 4.0), glow = pow(sd, 34.0), core = pow(sd, 220.0);
    // 雲: 頭上の平らな層を見上げた形に引き伸ばす。太陽の側へ少しずらした所の濃さで、明るい肩と暗い腹を決める
    vec2 p = d.xz / (e + 0.16) * 1.15, sp = uSun.xz / (uSun.y + 0.16) * 1.15;
    vec2 ts = sp - p; ts *= 0.30 / (length(ts) + 0.35);
    float cd = cloudDens(p);
    float thick = smoothstep(0.36, 0.70, cd);                          // 0 = 雲の切れ間、1 = 厚い雲
    float lit = 1.0 - smoothstep(0.30, 0.64, cloudDens(p + ts));
    // 雲の向こうの空: 全体は鈍い灰青。太陽の側は茶色がかった霞で、太陽のまわりだけ金色に明るい
    vec3 back = mix(vec3(0.115, 0.125, 0.14), vec3(0.030, 0.045, 0.075), pow(e, 0.55));
    back = mix(back, vec3(0.19, 0.155, 0.12), wide * 0.55);
    back += vec3(1.0, 0.76, 0.46) * (0.60 * glow + 3.0 * core);
    // 雲そのもの: 暗い腹、灰色の肩、太陽の側は茶色、薄い所と縁は金色に透ける
    vec3 cc = mix(vec3(0.020, 0.024, 0.034), vec3(0.100, 0.102, 0.108), lit);
    cc = mix(cc, vec3(0.17, 0.138, 0.105), wide * 0.55 * (0.3 + 0.7 * lit));
    cc += vec3(1.0, 0.70, 0.40) * (glow * 0.8 + pow(sd, 10.0) * 0.16) * (0.04 + 0.75 * lit * lit) * (0.30 + 0.70 * exp(-thick * 2.5));
    vec3 col = mix(back, cc, smoothstep(0.0, 0.35, thick));
    // 水平線の霞（太陽の下は暖かい色）と、水平線より下の遠い海
    vec3 haze = mix(vec3(0.115, 0.13, 0.155), vec3(0.42, 0.33, 0.23), pow(sd, 6.0));
    col = mix(col, haze, exp(-e * 11.0) * 0.8);
    if (d.y < 0.0) col = mix(haze * 0.8, vec3(0.015, 0.03, 0.06), smoothstep(0.0, -0.05, d.y));
    return col;
  }`;

// ---- 海面の細かい波: 継ぎ目なく並べられる小さな地図に、毎コマ、とがった波頭の小波を5段重ねて焼く（RG = 傾き、B = 高さ） ----
// 1段ごとに向きを変えて細かくしていく。向きを変える行列を整数にしてあるので、何段重ねても地図の端と端がぴったりつながる
const DETAIL_FRAG = `
  uniform float uT;
  varying vec2 vUv;
  float hw(vec2 i, float per) { i = mod(i, per); return fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453); }
  float pn(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hw(i, per), hw(i + vec2(1.0, 0.0), per), u.x), mix(hw(i + vec2(0.0, 1.0), per), hw(i + vec2(1.0, 1.0), per), u.x), u.y);
  }
  float oct(vec2 uv, float choppy) {
    vec2 wv = 1.0 - abs(sin(uv * 3.14159265)), swv = abs(cos(uv * 3.14159265));
    wv = mix(wv, swv, wv);
    return pow(1.0 - pow(wv.x * wv.y, 0.65), choppy);
  }
  float seaH(vec2 u) {
    float h = 0.0, amp = 1.0, choppy = 4.0, fi = 4.0, sp = 0.42;
    vec2 uv = u * 4.0;
    for (int i = 0; i < 5; i++) {
      float n = pn(u * fi + 17.0 * float(i), fi), n2 = pn(u * fi + 5.3 + 31.0 * float(i), fi);
      vec2 T = uT * sp * vec2(0.86, 0.5);
      h += amp * (0.62 * oct(uv + n - T, choppy) + 0.38 * oct(uv + n2 * 1.3 + T * 0.7 + 0.37, choppy));
      uv = mat2(2.0, -1.0, 1.0, 2.0) * uv; fi = floor(fi * 2.2361 + 0.5);
      amp *= 0.26; choppy = mix(choppy, 1.0, 0.2); sp *= 1.5;
    }
    return h;
  }
  void main() {
    const float e = 1.0 / 512.0;
    float h = seaH(vUv), hx = seaH(vUv + vec2(e, 0.0)), hy = seaH(vUv + vec2(0.0, e));
    gl_FragColor = vec4(clamp(vec2(hx - h, hy - h) / e / 44.0 + 0.5, 0.0, 1.0), clamp(h / 1.36, 0.0, 1.0), 1.0);
  }`;

// ---- 泡の模様: 継ぎ目のない網目（R・G）と、もやもや（B）、細かい粒（A） ----
const FOAM_LIB = `
  ${LIVE_GLSL}
  varying vec2 vUv;
  float hp(vec2 i, float per) { return h21(mod(i, per) + 0.37); }
  vec2 hp2(vec2 i, float per) { i = mod(i, per); return vec2(h21(i + 0.11), h21(i + 7.31)); }
  float vnp(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hp(i, per), hp(i + vec2(1.0, 0.0), per), u.x), mix(hp(i + vec2(0.0, 1.0), per), hp(i + vec2(1.0, 1.0), per), u.x), u.y);
  }
  float fbmp(vec2 p, float per) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnp(p, per); p *= 2.0; per *= 2.0; a *= 0.5; } return v; }
  vec2 worley(vec2 p, float per) {
    vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y)); float d = length(g + hp2(i + g, per) - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return vec2(d1, d2);
  }`;
const FOAM_FRAG = `
  ${FOAM_LIB}
  void main() {
    vec2 u = vUv, w = vec2(fbmp(u * 4.0, 4.0), fbmp(u * 4.0 + 1.7, 4.0)) - 0.5;
    vec2 a = worley(u * 6.0 + w * 1.5, 6.0), b = worley(u * 15.0 + w * 2.4 + 3.3, 15.0);
    float lace1 = 1.0 - smoothstep(0.02, 0.24, a.y - a.x), lace2 = 1.0 - smoothstep(0.02, 0.26, b.y - b.x);
    gl_FragColor = vec4(lace1, lace2, fbmp(u * 5.0 + 9.1, 5.0), fbmp(u * 28.0 + 2.3, 28.0));
  }`;
// ---- 泡のかたまり: もこもこした丸いこぶを4つの大きさで重ねた凹凸（R = 高さ、GB = 傾き、A = ごく細かい泡粒）。継ぎ目なし ----
const CLUMP_FRAG = `
  ${FOAM_LIB}
  float bill(vec2 p, float per) { float d = worley(p, per).x; return 1.0 - min(d * d * 1.7, 1.0); }
  float clumpH(vec2 u) {
    vec2 p = u + (vec2(fbmp(u * 4.0, 4.0), fbmp(u * 4.0 + 1.7, 4.0)) - 0.5) * 0.07;
    return 0.50 * bill(p * 6.0, 6.0) + 0.27 * bill(p * 13.0 + 2.2, 13.0) + 0.15 * bill(p * 29.0 + 4.1, 29.0) + 0.08 * bill(p * 61.0 + 1.3, 61.0);
  }
  void main() {
    const float e = 1.0 / 512.0;
    float h = clumpH(vUv);
    vec2 g = vec2(clumpH(vUv + vec2(e, 0.0)) - clumpH(vUv - vec2(e, 0.0)), clumpH(vUv + vec2(0.0, e)) - clumpH(vUv - vec2(0.0, e))) / (2.0 * e);
    gl_FragColor = vec4(h, clamp(g / 64.0 + 0.5, 0.0, 1.0), bill(vUv * 110.0 + 0.7, 110.0));
  }`;

// ---- 海: 形は版画風の海と同じうねり（だから艇の揺れもそのまま合う）。色は、空の映り込み・水の深い青・太陽のきらめき・白い泡 ----
const gerstnerLive = (n) => `
  uniform float uTime;
  uniform vec4 uWaves[${n}];
  vec3 gerstnerL(vec3 p, out vec3 normal, out float crest) {
    vec3 tangent = vec3(1.0, 0.0, 0.0), binormal = vec3(0.0, 0.0, 1.0), pos = p;
    crest = 0.0;
    for (int i = 0; i < ${n}; i++) {
      vec4 w = uWaves[i];
      vec2 d = normalize(w.xy);
      float k = 6.28318 / w.w, c = sqrt(9.8 / k), f = k * (dot(d, p.xz) - c * uTime), a = w.z / k;
      pos.x += d.x * a * cos(f); pos.y += a * sin(f); pos.z += d.y * a * cos(f);
      tangent += vec3(-d.x * d.x * w.z * sin(f), d.x * w.z * cos(f), -d.x * d.y * w.z * sin(f));
      binormal += vec3(-d.x * d.y * w.z * sin(f), d.y * w.z * cos(f), -d.y * d.y * w.z * sin(f));
      crest += w.z * sin(f);
    }
    normal = normalize(cross(binormal, tangent));
    return pos;
  }`;

export function makeLiveKit(renderer, { waves, sunDir, keyDir, mobile = false }) {
  const bake = makeBaker(renderer);
  const sunCol = new Color(1.0, 0.78, 0.55).multiplyScalar(2.4);
  // 空の地図（映り込み用の小さなもの。空の球そのものは画素ごとに描く）
  const skyU = { uSun: { value: sunDir }, uSkyT: { value: 0 } };
  const skyRT = target(512, 256, [RepeatWrapping, ClampToEdgeWrapping]);
  const skyBake = new ShaderMaterial({ uniforms: skyU, vertexShader: BAKE_VERT, depthTest: false, depthWrite: false,
    fragmentShader: `${LIVE_GLSL} ${skyGLSL(3)} varying vec2 vUv; void main() { gl_FragColor = vec4(sqrt(clamp(skyColor(skyDir(vUv)), 0.0, 1.0)), 1.0); }` });
  const tSky = { value: skyRT.texture };
  // 細かい波・泡の模様
  const detRT = target(mobile ? 256 : 512, mobile ? 256 : 512, [RepeatWrapping, RepeatWrapping]);
  const detBake = new ShaderMaterial({ uniforms: { uT: { value: 0 } }, vertexShader: BAKE_VERT, fragmentShader: DETAIL_FRAG, depthTest: false, depthWrite: false });
  const foamRT = target(512, 512, [RepeatWrapping, RepeatWrapping]);
  bake(new ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: FOAM_FRAG, depthTest: false, depthWrite: false }), foamRT);
  const clumpRT = target(512, 512, [RepeatWrapping, RepeatWrapping]);
  bake(new ShaderMaterial({ vertexShader: BAKE_VERT, fragmentShader: CLUMP_FRAG, depthTest: false, depthWrite: false }), clumpRT);
  let tick = 0;
  const shared = {
    tSky, tDetail: { value: detRT.texture }, tFoamPat: { value: foamRT.texture }, tClump: { value: clumpRT.texture },
    uSunDir: { value: sunDir }, uSunCol: { value: sunCol }, uExposure: { value: 1.0 }, uTime: { value: 0 },
    // 物に当たる主な光: 金色の空（太陽）は画面の奥にあって、そのままだと波も艇も逆光で暗く沈むので、右手前から当たる光として別に持つ
    uKeyDir: { value: keyDir || sunDir }, uKeyCol: { value: new Color(1.0, 0.90, 0.76).multiplyScalar(1.5) },
  };

  // 空の球
  const sky = new Mesh(new SphereGeometry(400, 48, 24), new ShaderMaterial({
    side: BackSide, depthWrite: false, uniforms: { ...skyU, uExposure: shared.uExposure },
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      ${LIVE_GLSL} ${skyGLSL(mobile ? 4 : 5)}
      uniform float uExposure; varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(aces(skyColor(normalize(vDir)) * uExposure), 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  // 海の網: 艇とカメラのまわりは細かく（約13cm）、遠くは粗く。細かい波を形としても持ち上げるので、近くの波の輪郭がとがって見える
  const oceanGeometry = () => {
    const n = mobile ? 230 : 400, S = 210, pos = new Float32Array((n + 1) * (n + 1) * 3), idx = new Uint32Array(n * n * 6);
    const warp = (a) => S * (0.12 * a + 0.88 * Math.sign(a) * Math.pow(Math.abs(a), 2.4));
    for (let j = 0, k = 0; j <= n; j++) for (let i = 0; i <= n; i++, k += 3) { pos[k] = warp(i / n * 2 - 1); pos[k + 2] = warp(j / n * 2 - 1); }
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k += 6) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.set([a, c, b, b, c, d], k);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3)); g.setIndex(new BufferAttribute(idx, 1));
    return g;
  };
  // 細かい波の地図を、大・中・小の3つの大きさで重ねて読む（向きも変えて、並べた継ぎ目が見えないようにする）。
  // 高さ1に対する実際の高さ（m）と1枚の大きさ（m）: 大 1.0/47、中 0.26/11、小 0.055/2.3
  const LAYERS = `
    const mat2 RA = mat2(0.8, 0.6, -0.6, 0.8), RB = mat2(0.94, -0.34, 0.34, 0.94);
    vec2 uvA(vec2 q) { return q / 47.0; }
    vec2 uvB(vec2 q) { return (RA * q) / 11.0 + 0.31; }
    vec2 uvC(vec2 q) { return (RB * q) / 2.3 + 0.57; }
    const float HA = 1.0, HB = 0.26, HC = 0.055;`;
  const makeOcean = () => new Mesh(oceanGeometry(), new ShaderMaterial({
    uniforms: {
      ...shared,
      uOffset: { value: new Vector2() }, uWaves: { value: waves.map(([a, b, c, d]) => new Vector4(a, b, c, d)) },
      uBoatDir: { value: new Vector2(1, 0) }, uGW: { value: new Vector2(0, -999) }, uGWDir: { value: new Vector2(1, 0) }, uGWHalf: { value: 16 },
    },
    vertexShader: `
      ${gerstnerLive(waves.length)} ${LAYERS}
      uniform sampler2D tDetail;
      uniform vec2 uOffset;
      varying vec3 vWorld, vNormal; varying float vHeight, vCrest;
      void main() {
        vec3 n, off = vec3(uOffset.x, 0.0, uOffset.y); float cr;
        vec3 p = gerstnerL(position + off, n, cr) - off;
        // 細かい波の高さ（艇のすぐまわりは控えめにして、船体が波に埋もれないようにする）
        vec2 q = p.xz + uOffset;
        float calm = 0.35 + 0.65 * smoothstep(1.5, 6.0, length(position.xz));
        float far = 1.0 - smoothstep(60.0, 150.0, length(position.xz));
        p.y += calm * (HA * (textureLod(tDetail, uvA(q), 0.0).b - textureLod(tDetail, uvA(q), 9.0).b)
          + HB * far * (textureLod(tDetail, uvB(q), 0.0).b - textureLod(tDetail, uvB(q), 9.0).b)) * 1.36;
        vNormal = n; vHeight = p.y; vCrest = cr;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: `
      ${LIVE_GLSL} ${SKY_READ} ${LAYERS}
      uniform sampler2D tDetail, tFoamPat;
      uniform vec3 uSunDir, uSunCol;
      uniform vec2 uOffset, uBoatDir, uGW, uGWDir;
      uniform float uGWHalf, uTime, uExposure;
      varying vec3 vWorld, vNormal; varying float vHeight, vCrest;
      void main() {
        vec2 q = vWorld.xz + uOffset;
        vec3 toCam = cameraPosition - vWorld; float dist = length(toCam); vec3 V = toCam / dist, L = uSunDir;
        vec4 a = texture2D(tDetail, uvA(q)), b = texture2D(tDetail, uvB(q)), c = texture2D(tDetail, uvC(q));
        float calm = 0.35 + 0.65 * smoothstep(1.5, 6.0, length(vWorld.xz));
        float nearC = exp(-dist * 0.05);
        // 傾き: 地図の値 → 実際の傾き（高さの倍率 ÷ 1枚の大きさ）。回して読んだ分は回し戻す
        vec2 sl = (a.rg - 0.5) * 44.0 * 1.36 * (HA / 47.0) * calm
          + transpose(RA) * ((b.rg - 0.5) * 44.0 * 1.36 * (HB / 11.0))
          + transpose(RB) * ((c.rg - 0.5) * 44.0 * 1.36 * (HC / 2.3) * nearC);
        vec3 Ng = normalize(vNormal);
        vec3 N = normalize(vec3(Ng.x / Ng.y - sl.x, 1.0, Ng.z / Ng.y - sl.y));
        float NV = max(dot(N, V), 0.0), NL = dot(N, L);
        // 水そのものの色: 深い群青。波の山と日の当たる斜面は明るい青、逆光では波の山が青緑に透ける
        float hD = a.b * 0.62 + b.b * 0.28 + c.b * 0.10;                         // 細かい波の高さ（0〜1）
        float hN = clamp(vHeight * 0.22 + 0.42 + (hD - 0.45) * 0.9, 0.0, 1.0);
        float wrap = clamp(NL * 0.6 + 0.45, 0.0, 1.0);
        vec3 body = mix(vec3(0.0020, 0.0075, 0.034), vec3(0.0060, 0.034, 0.150), smoothstep(0.10, 1.0, hN * 0.6 + wrap * 0.5));
        float toward = pow(max(dot(V, -L), 0.0), 3.0);
        body += vec3(0.014, 0.105, 0.155) * (0.25 + toward) * smoothstep(0.55, 1.0, hN);
        // 空の映り込み（細かい波でぼやけるので、空の地図はぼかして読む）
        float fres = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
        vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.05; R = normalize(R);
        vec3 refl = skyAt(R, mix(3.6, 5.5, smoothstep(6.0, 110.0, dist)));
        vec3 col = mix(body, refl, min(fres, 0.5) * 0.64);
        // 太陽のきらめき
        vec3 H = normalize(V + L); float nh = max(dot(N, H), 0.0);
        col += uSunCol * (pow(nh, 420.0) * 5.0 + pow(nh, 50.0) * 0.10);
        // 泡: うねりの山・小さな波頭・漂う古い泡・艇の航跡・大波の足元。網目の模様を、泡の量でしきい値を動かして切り出す
        vec2 pb = vWorld.xz;
        float al = -dot(pb, uBoatDir), la = dot(pb, vec2(-uBoatDir.y, uBoatDir.x));
        float wake = smoothstep(1.4, 3.6, al) * exp(-al / 15.0) * (1.0 - smoothstep(0.45 + al * 0.10, 1.3 + al * 0.17, abs(la)));
        float ring = 1.0 - smoothstep(0.92, 1.4, length(vec2(al / 2.7, la / 1.05)));
        vec2 pg = vWorld.xz - uGW;
        float gx = dot(pg, uGWDir), gz = dot(pg, vec2(-uGWDir.y, uGWDir.x));
        float foot = 1.0 - smoothstep(1.5, 11.0, length(vec2(max(abs(gx) - uGWHalf, 0.0), gz - 1.5)));
        vec2 qs = vec2(dot(q, vec2(0.86, 0.5)) / 17.0, dot(q, vec2(-0.5, 0.86)) / 3.4);      // 風の向きに長く引き伸ばした泡の筋
        vec4 f1 = texture2D(tFoamPat, q / 9.5), f2 = texture2D(tFoamPat, RA * q / 3.3 + 0.2), f3 = texture2D(tFoamPat, RB * q / 27.0 + 0.4), f4 = texture2D(tFoamPat, qs);
        float lace = f1.r * 0.50 + f2.g * 0.30 + f3.r * 0.28 + f4.r * 0.30, cloud = f3.b * 0.6 + f1.b * 0.4, fine = f2.a;
        float P = lace * 0.66 + cloud * 0.44 + (fine - 0.5) * 0.18;
        float peak = vCrest * 0.8 + (a.b - 0.45) * 1.9 + (b.b - 0.45) * 0.7;      // うねりの山の上に乗った小さな波の山ほど白くなる
        float crest = smoothstep(0.30, 1.0, peak), old = smoothstep(0.40, 0.72, fbm3(q * 0.05 + vec2(1.7, uTime * 0.01)));
        float amt = 0.26 + 0.80 * crest + 0.32 * old + 0.24 * smoothstep(-0.2, 0.7, peak) + 0.8 * wake + 0.6 * ring + 0.75 * foot;
        float foam = smoothstep(1.02 - amt, 1.22 - amt, P);
        float thick = smoothstep(1.28 - amt, 1.72 - amt, P + 0.25 * cloud);        // 泡の厚い所（真っ白）
        vec3 sunF = uSunCol * (0.10 + 0.55 * max(NL, 0.0));
        vec3 foamCol = (vec3(0.20, 0.25, 0.32) + sunF * 0.55) * mix(0.70, 1.0, thick) * (0.80 + 0.40 * fine);
        col = mix(col, foamCol, foam * mix(0.78, 1.0, thick));
        // 遠くは水平線の霞に溶かす
        vec3 hz = skyAt(normalize(vec3(-V.x, 0.015, -V.z)), 3.0);
        col = mix(col, hz, 1.0 - exp(-pow(dist / 135.0, 2.0)));
        gl_FragColor = vec4(aces(col * uExposure), 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  // 富士: 雪をかぶった青い山が、遠くの霞の向こうに見える
  const makeFuji = (geometry) => new Mesh(geometry, new ShaderMaterial({
    uniforms: shared,
    vertexShader: `varying vec3 vP, vW, vN; void main() { vP = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      ${LIVE_GLSL} ${SKY_READ}
      uniform vec3 uKeyDir, uKeyCol; uniform float uExposure;
      varying vec3 vP, vW, vN;
      void main() {
        float a = atan(vP.x, vP.z);
        float ridge = fbm(vec2(a * 9.0, vP.y * 0.16)), gully = fbm(vec2(a * 26.0, vP.y * 0.5));
        float line = 4.4 + 2.6 * (ridge - 0.5) + 1.3 * (gully - 0.5) + 0.5 * sin(a * 13.0);
        float snow = smoothstep(line - 0.9, line + 0.7, vP.y);
        vec3 N = normalize(vN + vec3(cos(a * 26.0), 0.0, sin(a * 26.0)) * 0.25 * (gully - 0.5));
        float kd = clamp(dot(N, uKeyDir) * 0.6 + 0.45, 0.0, 1.0);
        vec3 rock = vec3(0.010, 0.020, 0.045) * (0.5 + 0.9 * kd), white = (vec3(0.20, 0.25, 0.33) + uKeyCol * 0.50 * kd * kd) * (0.75 + 0.5 * gully);
        vec3 col = mix(rock, white, snow);
        vec3 V = normalize(cameraPosition - vW);
        vec3 hz = skyAt(normalize(vec3(-V.x, 0.03, -V.z)), 3.0);
        col = mix(col, hz, 0.20 + 0.45 * (1.0 - smoothstep(-3.0, 4.0, vP.y)));          // 遠くの霞。裾ほど濃い
        gl_FragColor = vec4(aces(col * uExposure), 1.0);
        #include <colorspace_fragment>
      }`,
  }));

  return {
    shared, sky, makeOcean, makeFuji, sunCol, finish: mobile ? null : makeFinish(renderer, shared), makeWave: (wave) => makeLiveWave(wave, shared), makeSpray: (wave) => makeLiveSpray(wave, shared, mobile),
    // 毎コマ: 細かい波を焼き直す。映り込み用の空は雲がゆっくり流れるだけなので、数コマに1回でよい
    update(time) {
      shared.uTime.value = time; skyU.uSkyT.value = time;
      detBake.uniforms.uT.value = time; bake(detBake, detRT);
      if (tick++ % (mobile ? 6 : 2) === 0) bake(skyBake, skyRT);
    },
  };
}

// ---- 大波の実写風の材質: 形と動きは版画の立体モデル（wave3d.js）そのまま。原画の2枚の層を「どこが泡で、どこが水か」の地図として読み、
// 泡はもこもこした白いかたまり（爪の1本ずつが泡の房になる）、水は深い群青に細い泡の筋、という実物の材質に置き換えて、光を当てる ----
function surfaceNormals(out, D, meta, Z, idx, canon, sign) {
  const xy = D.xy, n = xy.length / 2, P = new Float32Array(n * 3), CX = meta.size[0] / 2;
  for (let i = 0; i < n; i++) {
    const x = (xy[2 * i] / meta.xyScale - CX) / meta.ppu, y = (meta.baseY - xy[2 * i + 1] / meta.xyScale) / meta.ppu, k = 1 - Z[i] / meta.zs / canon.z;
    P[3 * i] = canon.x + k * (x - canon.x); P[3 * i + 1] = canon.y + k * (y - canon.y); P[3 * i + 2] = canon.z * (1 - k);
  }
  out.fill(0);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    // どの面も「決まった視点」から見た奥行きの地図なので、その視点を向く側が表（裏の面は sign = -1 で反転）
    const s = (nx * (canon.x - P[a]) + ny * (canon.y - P[a + 1]) + nz * (canon.z - P[a + 2]) < 0 ? -1 : 1) * sign;
    for (const v of [a, b, c]) { out[v] += s * nx; out[v + 1] += s * ny; out[v + 2] += s * nz; }
  }
  for (let i = 0; i < n * 3; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]);
    if (l > 1e-12) { out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; } else { out[i] = out[i + 1] = 0; out[i + 2] = sign; }
  }
}

function makeLiveWave(wave, shared) {
  const { uniforms, meta, live } = wave.userData, { parts, VERT, D } = live;
  const [W, H] = meta.size, BK = meta.back;
  const U = { ...shared, ...uniforms };
  const HEAD = `
    ${LIVE_GLSL} ${SKY_READ}
    uniform sampler2D tFoam, tWater, tBack, tFoamPat, tClump, tDetail;
    uniform float uTime, uMove, uExposure;
    uniform vec3 uCanon, uSunDir, uSunCol, uKeyDir, uKeyCol;
    varying vec3 vTk, vN, vW;
    varying float vGap, vOff;
    const vec2 SIZE = vec2(${W}.0, ${H}.0);
    vec3 pr(vec3 c) { return pow(max(c, 0.0), vec3(0.4545)); }             // 版の色の値（0〜1）に戻す
    // 面の上の凹凸（高さの勾配 g = 原画1画素あたり、k = 高さの倍率）から法線を作る
    vec3 bumped(vec3 N, vec2 t, vec2 g, float k) {
      vec3 dpx = dFdx(vW), dpy = dFdy(vW); vec2 dtx = dFdx(t), dty = dFdy(t);
      vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
      vec3 sg = sign(det) * (dot(g, dtx) * r1 + dot(g, dty) * r2);
      return normalize(abs(det) * N - k * sg);
    }
    // 泡のかたまりの凹凸（x = 高さ 0〜1、yz = 原画1画素あたりの勾配、w = 細かい泡粒）
    vec4 clumps(vec2 t) {
      vec4 a = texture2D(tClump, t / 460.0), b = texture2D(tClump, t / 170.0 + 0.37);
      return vec4(a.r * 0.62 + b.r * 0.38, ((a.gb - 0.5) * (0.62 / 460.0) + (b.gb - 0.5) * (0.38 / 170.0)) * 64.0, b.a);
    }
    // 泡: 白い。右手前からの光で房の丸みが出て、くぼみと陰は青みがかった灰色に沈む
    vec3 foamLit(vec3 N, vec3 V, float h, float bub, float shade) {
      float kd = clamp(dot(N, uKeyDir) * 0.55 + 0.45, 0.0, 1.0), ks = clamp(dot(N, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
      vec3 amb = mix(vec3(0.050, 0.075, 0.115), vec3(0.20, 0.25, 0.33), N.y * 0.5 + 0.5);
      vec3 col = amb + uKeyCol * kd * kd * 0.66 + uSunCol * pow(ks, 3.0) * 0.10;
      col *= mix(0.50, 1.0, smoothstep(0.15, 0.75, h)) * (0.90 + 0.20 * bub);
      return mix(col, col * vec3(0.40, 0.50, 0.68), shade) * 0.95;
    }
    // 水: 深い群青。光の当たる面は明るい青、薄い所は青緑に透け、空が映り込み、つやのある光が走る
    vec3 waterLit(vec3 N, vec3 V, float lum, float thin) {
      float NV = max(dot(N, V), 0.0), kd = clamp(dot(N, uKeyDir) * 0.6 + 0.4, 0.0, 1.0);
      vec3 body = mix(vec3(0.0018, 0.0070, 0.032), vec3(0.0060, 0.036, 0.165), clamp(lum * 0.6 + kd * 0.55, 0.0, 1.0));
      body += vec3(0.012, 0.11, 0.15) * thin;
      float fres = 0.02 + 0.98 * pow(1.0 - NV, 5.0);
      vec3 R = reflect(-V, N);
      vec3 refl = mix(vec3(0.004, 0.015, 0.05), skyAt(normalize(vec3(R.x, max(R.y, 0.02), R.z)), 4.2), smoothstep(-0.25, 0.15, R.y));
      vec3 col = mix(body, refl, min(fres, 0.7) * 0.7);
      col += uKeyCol * pow(max(dot(N, normalize(V + uKeyDir)), 0.0), 140.0) * 1.1 + uSunCol * pow(max(dot(N, normalize(V + uSunDir)), 0.0), 300.0) * 3.0;
      return col;
    }
    // 泡の縁: 原画の輪郭をぼかして読み、泡の薄い所ほど内側へ欠けさせる（輪郭の外へは出さない）
    float frothEdge(float aSoft, vec4 k) { float th = 0.50 + 0.34 * (1.0 - k.x) * (0.6 + 0.8 * k.w); return smoothstep(th - 0.07, th + 0.07, aSoft); }
    void put(vec3 col, float alpha) { gl_FragColor = vec4(aces(col * uExposure), alpha); }`;
  const mk = (kind, body) => new ShaderMaterial({
    side: DoubleSide, uniforms: U, vertexShader: VERT(kind, true), alphaToCoverage: true,
    fragmentShader: `${HEAD}
      ${kind === 'under' ? 'varying float vUD;' : ''}
      ${kind === 'back' ? 'varying float vS; varying vec3 vPs;' : ''}
      void main() {
        vec2 t = vTk.xy / vTk.z, uv = vec2(t.x / SIZE.x, 1.0 - t.y / SIZE.y);
        vec3 V = normalize(cameraPosition - vW), N0 = normalize(vN);
        vec4 k = clumps(t);
        ${body}
        #include <colorspace_fragment>
      }`,
  });
  const mats = {
    // 泡の殻の表: 爪と波頭は厚い泡。水色の影の所は薄い泡。原画で何も描かれていない広い白地（波の肩）は、泡のあいだから群青の水がのぞく
    outer: mk('outer', `
      vec4 c = texture2D(tFoam, uv), cw = textureLod(tFoam, uv, 5.5);
      float alpha = frothEdge(textureLod(tFoam, uv, 2.0).a, k);
      if (alpha < 0.02) discard;
      vec3 s = pr(c.rgb), sb = pr(textureLod(tFoam, uv, 3.2).rgb);
      float pale = smoothstep(0.35, 0.60, s.r) * (1.0 - smoothstep(0.72, 0.92, s.r));
      // 泡の層の中の藍: ぼかしても暗いままなら面（水がのぞいている所）、ぼかすと消えるなら線（爪の輪郭 → 泡の房のあいだの陰）
      float dark = 1.0 - smoothstep(0.30, 0.55, s.r), area = 1.0 - smoothstep(0.26, 0.46, sb.r);
      float wet = dark * area, ink = dark * (1.0 - area);
      float plain = smoothstep(0.84, 0.94, pr(cw.rgb).r) * smoothstep(0.90, 0.99, cw.a);    // 原画で何も描かれていない広い白地
      vec2 fl = vec2(dot(t, vec2(0.84, -0.54)), dot(t, vec2(0.54, 0.84)));                  // 波の背を駆け上がる向き
      float drift = uTime * 0.05 * uMove;
      float streak = fbm(vec2(fl.x * 0.004 - drift, fl.y * 0.03));
      float lace = texture2D(tFoamPat, vec2(fl.x / 1500.0 - drift * 0.4, fl.y / 330.0)).r;  // 流れに沿って長く引き伸ばした泡の網目
      vec4 kb = texture2D(tClump, t / 1250.0 + 0.13);                                       // 大きな泡のかたまり
      float dens = (1.0 - wet - 0.38 * pale) * mix(1.0, 0.16 + 0.42 * streak + 0.50 * lace, plain);
      float F = smoothstep(0.38, 0.62, dens * (0.42 + 0.55 * k.x + 0.45 * kb.r));
      vec2 g = k.yz * 0.30 + (kb.gb - 0.5) * (64.0 / 1250.0) * 0.9;
      vec3 foam = foamLit(bumped(N0, t, g, 1.0), V, k.x * 0.55 + kb.r * 0.45, k.w, max(ink * 0.62, pale * 0.30)) * mix(0.82, 1.06, kb.r);
      vec3 water = waterLit(bumped(N0, t, k.yz, 0.06), V, 0.35 + 0.5 * streak, exp(-vGap * 3.0) * 0.5);
      put(mix(water, foam, F), alpha);`),
    // 水の壁の表（えぐれた波面）: 原画の水色の筋は泡の筋に、白い粒は飛沫に。空洞の中心のまわりを流れる細い筋を足す
    front: mk('front', `
      vec4 c = texture2D(tWater, uv);
      float alpha = smoothstep(0.80, 0.94, textureLod(tWater, uv, 2.0).a);              // 泡の縁より必ず内側で終わらせる（縁から水がはみ出さない）
      if (alpha < 0.02) discard;
      vec3 s = pr(c.rgb);
      float white = smoothstep(0.40, 0.75, s.r), midB = smoothstep(0.44, 0.56, s.b) * (1.0 - white), ink = 1.0 - smoothstep(0.27, 0.37, s.b);
      vec2 rc = t - vec2(1712.0, 840.0); float r = length(rc), th = atan(rc.y, rc.x), flow = uTime * 0.22 * uMove;
      float st = fbm(vec2(r * 0.06, th * 2.6 + flow)), st2 = vnoise(vec2(r * 0.33, th * 7.0 + flow * 1.6));
      float lines = smoothstep(0.60, 0.78, st) * 0.55 + smoothstep(0.80, 0.95, st2) * 0.5;
      float fs = clamp(white * (0.55 + 0.8 * k.x) + lines * (0.30 + 0.70 * midB), 0.0, 1.0);
      vec3 dd = texture2D(tDetail, t / 300.0 + vec2(0.0, uTime * 0.02 * uMove)).rgb;
      vec3 Nw = bumped(N0, t, (dd.rg - 0.5) * (44.0 * 1.36 / 300.0), 0.10);
      float lum = 0.10 + 0.42 * smoothstep(1100.0, 300.0, t.y) + 0.30 * smoothstep(250.0, 700.0, r) + 0.22 * midB;   // 空洞の奥ほど暗い
      vec3 water = waterLit(Nw, V, lum, exp(-vGap * 2.2) * 0.7) * (1.0 - 0.5 * ink);
      vec3 foam = foamLit(bumped(N0, t, k.yz, 0.20), V, 0.55 + 0.45 * k.x, k.w, 0.15);
      put(mix(water, foam, fs), alpha);`),
    // 泡の殻の裏（ひさしの下側）: 陰になった泡。縁から少し入った所から奥は水の面
    under: mk('under', `
      float alpha = frothEdge(textureLod(tFoam, uv, 2.0).a, k);
      if (alpha < 0.02) discard;
      float hasWall = step(0.5, texture2D(tWater, uv).a);
      float e = 17.0 + 11.0 * abs(sin(t.y * 0.047 + 1.9 * sin(t.x * 0.013))) + 3.0 * sin(t.x * 0.071);
      float wet = smoothstep(e - 3.0, e + 3.0, vUD) * hasWall;
      vec3 foam = foamLit(bumped(N0, t, k.yz, 0.25), V, k.x, k.w, 0.45);
      vec3 water = waterLit(bumped(N0, t, k.yz, 0.05), V, 0.22, 0.0);
      put(mix(foam, water, wet), alpha);`),
    // 波の背中: 峰には泡がかぶさり、その下は背を流れ落ちる泡の筋と群青の水
    back: mk('back', `
      float alpha = smoothstep(0.80, 0.94, textureLod(tWater, uv, 2.0).a);
      if (alpha < 0.02) discard;
      float x = t.x - 0.35 * t.y, capK = smoothstep(${BK.xs - 12}.0, ${BK.xs + 150}.0, t.x);
      float streak = fbm(vec2(x * 0.02, vS * 0.004 - uTime * 0.06 * uMove));
      float capF = (1.0 - smoothstep(30.0, 170.0, vS)) * capK;
      float F = smoothstep(0.40, 0.60, (capF * 1.2 + 0.55 * smoothstep(0.50, 0.78, streak)) * (0.50 + k.x));
      vec3 foam = foamLit(bumped(N0, t, k.yz, 0.30), V, k.x, k.w, 0.10);
      vec3 water = waterLit(bumped(N0, t, k.yz, 0.06), V, 0.30 + 0.4 * streak, exp(-vGap * 3.0) * 0.5);
      put(mix(water, foam, F), alpha);`),
    cap: new ShaderMaterial({ side: DoubleSide, uniforms: U, vertexShader: parts.cap.material.vertexShader,
      fragmentShader: `${LIVE_GLSL} uniform float uExposure; void main() { gl_FragColor = vec4(aces(vec3(0.002, 0.008, 0.035) * uExposure), 1.0);
        #include <colorspace_fragment>
      }` }),
  };
  const print = {}, nv = D.xy.length / 2, canonAt = new Vector3(NaN, NaN, NaN);
  const nrm = { outer: [D.zo, D.idxF, 1], under: [D.zu, D.idxF, -1], front: [D.zf, D.idxW, 1], back: [D.zb, D.idxW, -1] };
  for (const key of Object.keys(nrm)) {
    nrm[key].push(new BufferAttribute(new Float32Array(nv * 3), 3));
    parts[key].geometry.setAttribute('aN', nrm[key][3]);
  }
  for (const key of Object.keys(mats)) print[key] = parts[key].material;
  return {
    mats,
    setLive(on) { for (const key of Object.keys(mats)) parts[key].material = on ? mats[key] : print[key]; },
    // 面の向き（法線）は「決まった視点」の位置で形ごと変わるので、視点が動いたときだけ作り直す（画面の縦横が切り替わったとき）
    update() {
      const c = uniforms.uCanon.value;
      if (c.distanceToSquared(canonAt) < 1e-9) return;
      canonAt.copy(c);
      for (const key of Object.keys(nrm)) { const [Z, idx, sign, attr] = nrm[key]; surfaceNormals(attr.array, D, meta, Z, idx, c, sign); attr.needsUpdate = true; }
    },
  };
}

// ---- 波頭のしぶきと霧: 泡の殻の縁（厚みがゼロに閉じる所）から粒を飛ばす。粒は大波と同じ「原画の上の位置＋奥行き」で動かすので、
// 大波のうねりにそのまま付いていく。粒の位置は毎コマGPUで時刻から直接決める（CPUでは何も更新しない） ----
// 大波の骨組みの動き。wave3d.js の頂点シェーダーと同じ式（向こうを変えたら、ここも合わせる）
const WAVE_DEFORM = `
  vec2 rotW(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
  vec3 waveDeform(vec2 t, float z, float T, float move) {
    float ph = T * 0.9, surge = sin(ph), cph = sin(ph - 0.6);
    float hgt = 1.0 - smoothstep(150.0, 1400.0, t.y);
    vec2 d = vec2(0.0);
    d.y -= hgt * hgt * 55.0 * surge;
    d.x += hgt * 60.0 * surge;
    vec2 C = vec2(1712.0, 840.0), r = t - C;
    float dist = length(r);
    float wc = smoothstep(1252.0, 1702.0, t.x) * (1.0 - smoothstep(700.0, 1150.0, t.y));
    float curl = wc * smoothstep(60.0, 600.0, dist);
    d += rotW(r, curl * 0.13 * cph) - r;
    d.y += hgt * (1.0 - wc) * 12.0 * sin(t.x * 0.012 + t.y * 0.004 - T * 3.0);
    float fin = wc * smoothstep(250.0, 700.0, dist);
    d += fin * 14.0 * vec2(sin(t.y * 0.05 + T * 4.0), cos(t.x * 0.045 + T * 3.3));
    float wf = (1.0 - smoothstep(632.0, 1012.0, t.x)) * smoothstep(650.0, 1000.0, t.y) * (1.0 - smoothstep(1040.0, 1190.0, t.y));
    d.y += wf * 14.0 * sin(T * 1.3 + t.x * 0.01);
    float zz = z * (1.0 + move * 0.10 * wc * cph) + move * (curl * 0.7 * cph + hgt * 0.35 * surge + fin * 0.22 * sin(t.x * 0.03 + T * 3.7));
    return vec3(t + d * move, zz);
  }`;

function makeLiveSpray(wave, shared, mobile) {
  const { uniforms, meta, live } = wave.userData, { D } = live;
  const [W] = meta.size, PPU = meta.ppu, BASEY = meta.baseY, ZS = meta.zs, nv = D.xy.length / 2;
  let seed = 4463;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // 粒の出どころ: 泡の殻の輪郭の頂点（表と裏の奥行きが同じ = 厚みゼロ）。波頭と爪のあたりを多く、波の肩と手前の泡は少なく
  const inF = new Uint8Array(nv);
  for (const i of D.idxF) inF[i] = 1;
  const cand = [], wsum = [];
  let acc = 0;
  for (let i = 0; i < nv; i++) {
    if (!inF[i]) continue;
    const x = D.xy[2 * i] / meta.xyScale, y = D.xy[2 * i + 1] / meta.xyScale, zo = D.zo[i] / ZS, thick = (D.zo[i] - D.zu[i]) / ZS;
    let w = 0;
    if (thick < 0.08) w = x > 1250 && y < 1000 ? 1 : y < 700 ? 0.22 : 0.10;
    else if (x > 1250 && y < 1000 && zo > 2.2) w = 0.35;                   // 手前へ張り出した爪の表面からも飛ぶ
    if (w > 0) { cand.push([x, y, zo]); acc += w; wsum.push(acc); }
  }
  const pick = () => {
    const r = rnd() * acc; let lo = 0, hi = wsum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (wsum[m] < r) lo = m + 1; else hi = m; }
    return cand[lo];
  };
  const U = { ...shared, ...uniforms, uPx: { value: 800 }, uSea: { value: 1052 } };
  const build = (n, emit, params) => {
    const e = new Float32Array(n * 3), sd = new Float32Array(n * 4), geo = new BufferGeometry();
    for (let i = 0; i < n; i++) { e.set(emit(), i * 3); sd.set([rnd(), rnd(), rnd(), rnd()], i * 4); }
    geo.setAttribute('position', new BufferAttribute(e, 3));
    geo.setAttribute('aSeed', new BufferAttribute(sd, 4));
    const m = new Points(geo, new ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false,
      vertexShader: `
        ${WAVE_DEFORM}
        uniform float uTime, uMove, uPx, uSea;
        uniform vec3 uCanon;
        attribute vec4 aSeed;
        varying float vA, vShade;
        void main() {
          float life = ${params.life};
          float ph = fract(aSeed.x + uTime / life * uMove), tau = ph * life;
          vec3 e = waveDeform(position.xy, position.z, uTime, uMove);
          vec2 out2 = normalize(position.xy - vec2(1712.0, 840.0));
          vec2 v0 = ${params.vel};
          vec2 tp = e.xy + v0 * tau + vec2(0.0, 0.5 * ${params.grav} * tau * tau);
          float zz = e.z + ${params.zoff} + (${params.zvel}) * tau;
          vec3 p0 = vec3((tp.x - ${W / 2}.0) / ${PPU}, (${BASEY}.0 - tp.y) / ${PPU}, 0.0);
          vec3 p = uCanon + (1.0 - zz / uCanon.z) * (p0 - uCanon);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(uPx * length(modelMatrix[0].xyz) * (${params.size}) / -mv.z, 220.0);
          vA = (${params.alpha}) * smoothstep(0.0, ${params.fadeIn}, ph) * (1.0 - smoothstep(${params.fadeOut}, 1.0, ph)) * (1.0 - smoothstep(uSea - 50.0, uSea + 10.0, tp.y));
          vShade = aSeed.z;
        }`,
      fragmentShader: `
        ${LIVE_GLSL}
        uniform float uExposure; uniform vec3 uKeyCol, uSunCol;
        varying float vA, vShade;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
          float a = ${params.soft ? 'exp(-r2 * 3.2) * (1.0 - smoothstep(0.7, 1.0, r2))' : '1.0 - smoothstep(0.35, 1.0, r2)'};
          vec3 col = vec3(0.20, 0.25, 0.33) + uKeyCol * (${params.lit}) + uSunCol * ${params.glint} * pow(vShade, 6.0);
          gl_FragColor = vec4(aces(col * uExposure), a * vA);
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false; m.renderOrder = params.order;
    return m;
  };
  const g = new Group();
  // 水滴: 波頭から外へ、風下（右）へ飛んで落ちる
  g.add(build(mobile ? 1300 : 2600, pick, {
    life: '1.3 + 1.7 * aSeed.y', vel: 'out2 * (40.0 + 230.0 * aSeed.z * aSeed.z) + vec2(60.0 + 200.0 * aSeed.w, -(40.0 + 250.0 * aSeed.z))', grav: '430.0',
    zoff: '0.05', zvel: '0.2 + 1.3 * aSeed.w', size: '0.05 + 0.13 * aSeed.w * aSeed.w', alpha: '0.55 + 0.4 * aSeed.z', fadeIn: '0.04', fadeOut: '0.55',
    soft: false, lit: '0.42 + 0.25 * vShade', glint: '0.55', order: 3,
  }));
  // 霧: 波頭のまわりにただよう細かいしぶきの雲（輪郭をやわらかくする）
  g.add(build(mobile ? 150 : 300, pick, {
    life: '2.6 + 2.4 * aSeed.y', vel: 'out2 * (10.0 + 50.0 * aSeed.z) + vec2(30.0 + 70.0 * aSeed.w, -(10.0 + 60.0 * aSeed.z))', grav: '60.0',
    zoff: '0.5 + 1.0 * aSeed.w', zvel: '0.3', size: '(0.9 + 1.9 * aSeed.w) * (0.6 + 0.8 * ph)', alpha: '0.10 + 0.10 * aSeed.z', fadeIn: '0.25', fadeOut: '0.45',
    soft: true, lit: '0.36', glint: '0.0', order: 2,
  }));
  // 足元の霧: 大波が海にぶつかる所から立ちのぼる
  g.add(build(mobile ? 90 : 180, () => [150 + rnd() * 2050, 1010 + rnd() * 50, 1.2 + rnd() * 3.0], {
    life: '3.0 + 3.0 * aSeed.y', vel: 'vec2(20.0 + 40.0 * aSeed.w, -(20.0 + 50.0 * aSeed.z))', grav: '8.0',
    zoff: '0.0', zvel: '0.2', size: '(1.6 + 2.6 * aSeed.w) * (0.6 + 0.8 * ph)', alpha: '0.09 + 0.09 * aSeed.z', fadeIn: '0.3', fadeOut: '0.4',
    soft: true, lit: '0.30', glint: '0.0', order: 2,
  }));
  g.userData = {
    // 粒の見かけの大きさを画面の大きさに合わせる（描く高さの画素数と画角から）。海面の高さは大波の沈め方から
    setView(heightPx, fovDeg, seaY) { U.uPx.value = heightPx / (2 * Math.tan(fovDeg * Math.PI / 360)); if (seaY != null) U.uSea.value = BASEY - seaY * PPU; },
  };
  return g;
}

// ---- 仕上げ（写真らしさ）: 描き終えた画面を写し取り、明るい所のにじみ（空の金色・白い泡・波のきらめき）、四隅の落ち込み、
// フィルムの粒、ごく弱い色の調整を足して描き直す。版画の見え方では使わない ----
function makeFinish(renderer, shared) {
  const bake = makeBaker(renderer), size = new Vector2(), LV = 5;
  let frame = null, down = [], up = [];
  const mat = (frag, uniforms) => new ShaderMaterial({ uniforms, vertexShader: BAKE_VERT, fragmentShader: frag, depthTest: false, depthWrite: false });
  const uSrc = { value: null }, uTexel = { value: new Vector2() }, uAdd = { value: null };
  // 1段目: 画面を1/4に縮めながら、明るい所だけを取り出す。2段目以降: 半分ずつに縮める
  const first = mat(`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
    vec3 rd(vec2 o) { vec3 c = pow(texture2D(tSrc, vUv + o * uTexel).rgb, vec3(2.2)); return c * smoothstep(0.42, 0.95, max(c.r, max(c.g, c.b))); }
    void main() { gl_FragColor = vec4(0.25 * (rd(vec2(-1.0, -1.0)) + rd(vec2(1.0, -1.0)) + rd(vec2(-1.0, 1.0)) + rd(vec2(1.0, 1.0))), 1.0); }`, { tSrc: uSrc, uTexel });
  const half = mat(`uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
    void main() { vec2 o = uTexel * 0.5; gl_FragColor = vec4(0.25 * (texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + o).rgb), 1.0); }`, { tSrc: uSrc, uTexel });
  // 広げながら足し戻す
  const widen = mat(`uniform sampler2D tSrc, tAdd; uniform vec2 uTexel; varying vec2 vUv;
    void main() { vec2 o = uTexel; vec3 b = 0.25 * (texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + o).rgb);
      gl_FragColor = vec4(b + texture2D(tAdd, vUv).rgb, 1.0); }`, { tSrc: uSrc, tAdd: uAdd, uTexel });
  const comp = mat(`${LIVE_GLSL}
    uniform sampler2D tFrame, tGlow; uniform float uTime; varying vec2 vUv;
    void main() {
      vec3 c = pow(texture2D(tFrame, vUv).rgb, vec3(2.2));
      c += texture2D(tGlow, vUv).rgb * 0.085;
      vec2 q = vUv - 0.5;
      c *= mix(0.62, 1.0, smoothstep(0.92, 0.30, length(q * vec2(1.05, 1.25))));                        // 四隅の落ち込み
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(c * vec3(0.95, 1.0, 1.07), c * vec3(1.05, 1.0, 0.93), smoothstep(0.03, 0.55, l));         // 暗い所は冷たく、明るい所は暖かく
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));
      vec3 gq = fract(vec3(gl_FragCoord.xyx) * vec3(0.1031, 0.1030, 0.0973) + fract(uTime * 7.31)); gq += dot(gq, gq.yzx + 33.33);
      c += (fract((gq.x + gq.y) * gq.z) - 0.5) * 0.028;                                                 // フィルムの粒
      gl_FragColor = vec4(c, 1.0);
    }`, { tFrame: { value: null }, tGlow: { value: null }, uTime: shared.uTime });
  const rt = (w, h) => { const t = target(Math.max(w, 2), Math.max(h, 2), [ClampToEdgeWrapping, ClampToEdgeWrapping], false); return t; };
  return {
    render() {
      renderer.getDrawingBufferSize(size);
      const w = Math.floor(size.x), h = Math.floor(size.y);
      if (!frame || frame.image.width !== w || frame.image.height !== h) {
        if (frame) frame.dispose(); down.concat(up).forEach((t) => t.dispose());
        frame = new FramebufferTexture(w, h); frame.minFilter = frame.magFilter = LinearFilter;
        down = []; up = [];
        for (let i = 0; i < LV; i++) { down.push(rt(w >> (i + 2), h >> (i + 2))); if (i < LV - 1) up.push(rt(w >> (i + 2), h >> (i + 2))); }
      }
      renderer.copyFramebufferToTexture(frame);
      uSrc.value = frame; uTexel.value.set(1 / w, 1 / h); bake(first, down[0]);
      for (let i = 1; i < LV; i++) { uSrc.value = down[i - 1].texture; uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height); bake(half, down[i]); }
      let src = down[LV - 1];
      for (let i = LV - 2; i >= 0; i--) { uSrc.value = src.texture; uAdd.value = down[i].texture; uTexel.value.set(1 / src.width, 1 / src.height); bake(widen, up[i]); src = up[i]; }
      comp.uniforms.tFrame.value = frame; comp.uniforms.tGlow.value = src.texture;
      bake(comp, null, true);
    },
  };
}

// ---- 艇の実写風の材質: 光の当たり方は物理ベース。明るさの丸めは海や空と同じ式にそろえる ----
function filmic(mat, patch) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <tonemapping_fragment>',
      'gl_FragColor.rgb = clamp((gl_FragColor.rgb * (2.51 * gl_FragColor.rgb + 0.03)) / (gl_FragColor.rgb * (2.43 * gl_FragColor.rgb + 0.59) + 0.14), 0.0, 1.0);');
    if (patch) patch(sh);
  };
  return mat;
}
export function liveBoatMaterials() {
  return {
    hull: (map) => filmic(new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.42, metalness: 0.0 })),
    sail: (map, side = DoubleSide) => filmic(new MeshStandardMaterial({ map, side, roughness: 0.85, metalness: 0.0 })),
    spar: filmic(new MeshStandardMaterial({ color: '#aeb4bb', roughness: 0.38, metalness: 0.85 })),
    wire: filmic(new MeshStandardMaterial({ color: '#30343a', roughness: 0.5, metalness: 0.6 })),
    // 一から起こした艇（src/dinghy470.js）: 色は頂点の色。塗装の面のつやは色の明るさから決める（白い船体・デッキはつやあり、
    // ロープや黒い部品はつや消し）。金属は、まわりの景色の映り込みを持たないので、つや消しの銀色（アルマイト）として描く
    paint: filmic(new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.0 }), (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  roughnessFactor = mix(0.86, 0.36, smoothstep(0.55, 0.8, dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
#endif`);
    }),
    metal: filmic(new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 })),
  };
}
