// トップ画面の3Dシーン（海・空・470級ヨット）
// ビルド: npx esbuild src/hero3d.js --bundle --minify --format=esm --outfile=js/hero3d.min.js
import {
  WebGLRenderer, Scene, Vector2, Vector4, PerspectiveCamera, Color, Fog, Vector3, Group, Mesh,
  PlaneGeometry, SphereGeometry, CylinderGeometry, BoxGeometry, BufferGeometry,
  BufferAttribute, ShaderMaterial, MeshStandardMaterial, DoubleSide, BackSide,
  HemisphereLight, DirectionalLight, Points, PointsMaterial, CanvasTexture,
  SRGBColorSpace, ACESFilmicToneMapping, AdditiveBlending, MathUtils
} from 'three';

const SUN_DIR = new Vector3(-0.55, 0.16, -0.82).normalize();
const COL = {
  zenith: new Color('#061426'),
  horizon: new Color('#ff7a3d'),
  haze: new Color('#3a4a68'),
  deep: new Color('#021627'),
  shallow: new Color('#0a3a5c'),
};

// ---- 波（Gerstner）: シェーダーとJSで同じ式を使い、艇を波に乗せる ----
const WAVES = [
  // dirX, dirZ, steepness, wavelength
  [1.0, 0.25, 0.16, 30],
  [0.7, 0.75, 0.14, 16],
  [0.2, 1.0, 0.12, 9.5],
  [-0.6, 0.8, 0.08, 5.6],
];
const G = 9.8;
function waveHeight(x, z, t) {
  let y = 0;
  for (const [dx, dz, s, L] of WAVES) {
    const len = Math.hypot(dx, dz);
    const k = (2 * Math.PI) / L;
    const c = Math.sqrt(G / k);
    const f = k * ((dx / len) * x + (dz / len) * z - c * t);
    y += (s / k) * Math.sin(f);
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
      uSun: { value: SUN_DIR },
      uDeep: { value: COL.deep },
      uShallow: { value: COL.shallow },
      uSky: { value: COL.horizon },
      uHaze: { value: COL.haze },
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
      uniform vec3 uSun, uDeep, uShallow, uSky, uHaze;
      uniform float uTime;
      uniform vec2 uOffset;
      varying vec3 vWorld;
      varying vec3 vNormal;
      varying float vHeight;
      void main() {
        // 細かいさざ波は法線だけで表現（頂点を増やさない）
        vec2 q = vWorld.xz + uOffset;
        float dist = length(vWorld.xz - cameraPosition.xz);
        float fade = 1.0 - smoothstep(20.0, 120.0, dist);
        vec2 r = vec2(0.0);
        r += vec2(cos(q.x * 1.9 + q.y * 0.7 - uTime * 2.3), cos(q.y * 2.3 - q.x * 0.4 - uTime * 2.0)) * 0.10;
        r += vec2(cos(q.x * 4.1 - q.y * 2.7 + uTime * 3.1), cos(q.y * 3.7 + q.x * 1.9 - uTime * 2.7)) * 0.06;
        r += vec2(cos(q.x * 8.3 + q.y * 5.1 - uTime * 4.0), cos(q.y * 7.9 - q.x * 4.3 + uTime * 3.6)) * 0.035;
        vec3 n = normalize(vNormal + vec3(r.x, 0.0, r.y) * fade);
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 water = mix(uDeep, uShallow, clamp(vHeight * 0.3 + 0.3, 0.0, 1.0));
        float toSun = max(dot(reflect(-v, n), uSun), 0.0);
        vec3 refl = mix(uHaze * 0.55, uSky, pow(toSun, 10.0));
        vec3 col = mix(water, refl, clamp(fres, 0.0, 0.85));
        float spec = pow(max(dot(reflect(-uSun, n), v), 0.0), 600.0);
        col += vec3(1.0, 0.8, 0.55) * spec * 6.0;
        float foam = smoothstep(0.75, 1.3, vHeight) * (0.6 + 0.4 * r.x * 5.0);
        col = mix(col, vec3(0.82, 0.88, 0.94), clamp(foam, 0.0, 1.0) * 0.45);
        col = mix(col, uHaze * 0.8 + uSky * 0.2, smoothstep(60.0, 200.0, dist));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(geo, mat);
}

function makeSky() {
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: COL.zenith }, uHorizon: { value: COL.horizon },
      uHaze: { value: COL.haze }, uSun: { value: SUN_DIR },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uZenith, uHorizon, uHaze, uSun;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        float s = max(dot(d, uSun), 0.0);
        vec3 col = mix(uHaze, uZenith, pow(h, 0.45));
        col = mix(col, uHorizon, pow(1.0 - h, 6.0) * (0.35 + 0.65 * pow(s, 2.0)));
        col += vec3(1.0, 0.55, 0.25) * pow(s, 18.0) * 0.9;
        col += vec3(1.0, 0.9, 0.75) * smoothstep(0.9990, 0.9996, s) * 1.6;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(new SphereGeometry(400, 64, 32), mat);
}

// ---- 艇体: 断面をつないで作る（全長4.7m＝470級） ----
function makeHull() {
  const L = 4.7, B = 0.84, D = 0.42;
  const NS = 40, NC = 18;
  const pos = [], idx = [];
  const sheer = (s) => 0.38 + 0.12 * Math.pow(s, 2.5);
  for (let i = 0; i <= NS; i++) {
    const s = i / NS; // 0=船尾 1=船首
    const x = -L / 2 + s * L;
    const b = B * Math.pow(Math.max(1 - Math.pow(s, 2.4), 0), 0.75) * (0.82 + 0.18 * Math.sin(Math.PI * Math.min(s / 0.45, 1) / 2));
    const keel = -D * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(s * 1.1, 1))) + 0.28 * Math.pow(s, 3);
    const top = sheer(s);
    for (let j = 0; j <= NC; j++) {
      const th = (j / NC) * Math.PI;
      const z = b * Math.cos(th);
      const t = Math.pow(Math.sin(th), 0.55);
      const y = top + (keel - top) * t;
      pos.push(x, y, z);
    }
  }
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < NC; j++) {
      const a = i * (NC + 1) + j, b = a + NC + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const hull = new BufferGeometry();
  hull.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  hull.setIndex(idx);
  hull.computeVertexNormals();

  // デッキ（舷側の上端をつなぐ）
  const dp = [], di = [];
  for (let i = 0; i <= NS; i++) {
    const p0 = i * (NC + 1), p1 = p0 + NC;
    dp.push(pos[p0 * 3], pos[p0 * 3 + 1], pos[p0 * 3 + 2], pos[p1 * 3], pos[p1 * 3 + 1], pos[p1 * 3 + 2]);
  }
  for (let i = 0; i < NS; i++) {
    const a = i * 2;
    di.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const deck = new BufferGeometry();
  deck.setAttribute('position', new BufferAttribute(new Float32Array(dp), 3));
  deck.setIndex(di);
  deck.computeVertexNormals();

  const g = new Group();
  g.add(new Mesh(hull, new MeshStandardMaterial({ color: '#f4f6f8', roughness: 0.25, metalness: 0.05, side: DoubleSide })));
  const deckMesh = new Mesh(deck, new MeshStandardMaterial({ color: '#c9d3dc', roughness: 0.6, side: DoubleSide }));
  deckMesh.position.y = 0.002;
  g.add(deckMesh);
  // 喫水線のオレンジのライン
  const stripe = new Mesh(new BoxGeometry(4.2, 0.05, 0.86), new MeshStandardMaterial({ color: '#ff6a2b', roughness: 0.4 }));
  stripe.position.set(-0.15, 0.3, 0);
  stripe.scale.z = 1.01;
  g.add(stripe);
  return g;
}

// ---- 帆: 格子状のメッシュにして、ふくらみと揺れを付ける ----
function makeSail(width, height, texture) {
  const NU = 12, NV = 20;
  const geo = new PlaneGeometry(1, 1, NU, NV);
  const base = geo.attributes.position.array.slice();
  const mat = new MeshStandardMaterial({
    color: '#ffffff', map: texture || null, roughness: 0.55, side: DoubleSide,
    transparent: true, opacity: 0.97, emissive: new Color('#ffb487'), emissiveIntensity: 0.08,
  });
  const mesh = new Mesh(geo, mat);
  mesh.userData = { base, NU, NV, width, height };
  return mesh;
}
function shapeSail(mesh, t, camber, flutter) {
  const { base, width, height } = mesh.userData;
  const arr = mesh.geometry.attributes.position.array;
  for (let i = 0; i < arr.length; i += 3) {
    const u = base[i] + 0.5;      // 0=ラフ(マスト側) 1=リーチ
    const v = base[i + 1] + 0.5;  // 0=フット 1=ヘッド
    const chord = width * (1 - v * 0.96);
    const x = -u * chord;
    const y = v * height;
    const bulge = Math.sin(Math.PI * Math.min(u * 1.15, 1)) * chord * camber;
    const wob = Math.sin(t * 9 + v * 6 + u * 4) * flutter * u * (0.4 + v);
    arr[i] = x;
    arr[i + 1] = y;
    arr[i + 2] = bulge + wob;
  }
  mesh.geometry.attributes.position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

function sailTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 512;
  const x = c.getContext('2d');
  x.fillStyle = '#fbfbfa'; x.fillRect(0, 0, 256, 512);
  x.strokeStyle = 'rgba(0,0,0,0.06)'; x.lineWidth = 2;
  for (let y = 40; y < 512; y += 46) { x.beginPath(); x.moveTo(0, y); x.lineTo(256, y + 10); x.stroke(); }
  x.save(); x.translate(128, 190);
  x.fillStyle = '#0b2a4a'; x.font = '900 64px Montserrat, Arial, sans-serif'; x.textAlign = 'center';
  x.fillText('TKU', 0, 0);
  x.fillStyle = '#ff6a2b'; x.fillRect(-70, 22, 140, 10);
  x.restore();
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

function makeBoat() {
  const boat = new Group();
  boat.add(makeHull());
  const metal = new MeshStandardMaterial({ color: '#b8c2cc', metalness: 0.8, roughness: 0.3 });
  const mastH = 6.8;
  const mast = new Mesh(new CylinderGeometry(0.035, 0.05, mastH, 8), metal);
  mast.position.set(0.55, 0.4 + mastH / 2, 0);
  boat.add(mast);

  const boomPivot = new Group();
  boomPivot.position.set(0.55, 1.25, 0);
  const boom = new Mesh(new CylinderGeometry(0.03, 0.03, 2.6, 8), metal);
  boom.rotation.z = Math.PI / 2;
  boom.position.x = -1.3;
  boomPivot.add(boom);
  const main = makeSail(2.55, 5.6, sailTexture());
  main.position.set(0, 0.04, 0);
  boomPivot.add(main);
  boat.add(boomPivot);

  const jibPivot = new Group();
  jibPivot.position.set(2.25, 0.5, 0);
  const jib = makeSail(1.55, 4.2);
  jib.rotation.z = 0.36; // フォアステイの傾き
  jibPivot.add(jib);
  boat.add(jibPivot);

  // 乗員2人（シルエット）
  const crewMat = new MeshStandardMaterial({ color: '#16202b', roughness: 0.8 });
  const vestMat = new MeshStandardMaterial({ color: '#ff6a2b', roughness: 0.7 });
  [[-0.9, 0], [0.0, 0]].forEach(([x], i) => {
    const p = new Group();
    const body = new Mesh(new CylinderGeometry(0.16, 0.18, 0.6, 8), i ? vestMat : crewMat);
    body.position.y = 0.3;
    const head = new Mesh(new SphereGeometry(0.12, 12, 8), crewMat);
    head.position.y = 0.72;
    p.add(body, head);
    p.position.set(x, 0.45, -0.78);
    p.rotation.x = -0.9; // ハイクアウト（体を外に乗り出す）
    boat.add(p);
  });

  boat.userData = { boomPivot, main, jibPivot, jib };
  return boat;
}

function makeSpray() {
  const N = 260;
  const geo = new BufferGeometry();
  const p = new Float32Array(N * 3), vel = new Float32Array(N * 3), life = new Float32Array(N);
  geo.setAttribute('position', new BufferAttribute(p, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 32, 32);
  const mat = new PointsMaterial({ size: 0.12, map: new CanvasTexture(c), transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.85 });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  pts.userData = { p, vel, life, N, next: 0 };
  return pts;
}

export function initHero3D(canvas, { onReady } = {}) {
  const isMobile = matchMedia('(max-width: 768px)').matches;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
  } catch (e) {
    return null; // WebGLが使えない端末は写真のまま
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.25 : 1.6));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = COL.zenith;
  scene.fog = new Fog(COL.haze, 80, 300);
  const camera = new PerspectiveCamera(42, 1, 0.1, 900);

  scene.add(makeSky());
  const ocean = makeOcean(isMobile ? 180 : 300);
  scene.add(ocean);
  scene.add(new HemisphereLight('#ffc9a3', '#0a2238', 1.1));
  const sun = new DirectionalLight('#ffd1a8', 2.4);
  sun.position.copy(SUN_DIR).multiplyScalar(50);
  scene.add(sun);
  const rim = new DirectionalLight('#7fb8ff', 0.7);
  rim.position.set(20, 15, 25);
  scene.add(rim);

  const boat = makeBoat();
  scene.add(boat);
  const spray = makeSpray();
  scene.add(spray);

  const BOAT_YAW = -1.45; // 艇の向き（風上側をカメラに見せ、乗員と傾きが見える角度）
  const state = { mx: 0, my: 0, scroll: 0, running: true, visible: true };

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w / h < 0.8 ? 55 : 42;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);
  addEventListener('pointermove', (e) => {
    state.mx = e.clientX / innerWidth - 0.5;
    state.my = e.clientY / innerHeight - 0.5;
  }, { passive: true });
  addEventListener('scroll', () => {
    state.scroll = MathUtils.clamp(scrollY / (canvas.clientHeight || 1), 0, 1);
  }, { passive: true });

  const io = new IntersectionObserver(([en]) => { state.visible = en.isIntersecting; });
  io.observe(canvas);
  document.addEventListener('visibilitychange', () => { state.running = !document.hidden; });

  const fwd = new Vector3(), tmp = new Vector3(), look = new Vector3(), UP = new Vector3(0, 1, 0);
  let t = 0, last = performance.now(), first = true;

  function frame(now) {
    requestAnimationFrame(frame);
    if (!first && (!state.running || !state.visible)) { last = now; return; }
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (!reduce) t += dt;
    const time = t + 4.0;

    ocean.material.uniforms.uTime.value = time;
    // 艇は前進している体で、波の位相を後ろに流す（艇自体は原点に置く）
    const speed = 3.2;
    const travel = (time * speed) % 5000;
    const bx = travel * Math.cos(BOAT_YAW), bz = -travel * Math.sin(BOAT_YAW);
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

    // 船首のしぶき
    const sp = spray.userData;
    if (!reduce && hb > hc - 0.05) {
      for (let k = 0; k < (isMobile ? 3 : 6); k++) {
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

    // カメラ: ゆっくり回り込み＋マウスで少し動く＋スクロールで低く寄る
    const narrow = camera.aspect < 0.8;
    const s = state.scroll;
    const ang = 0.75 + Math.sin(time * 0.08) * 0.12 + state.mx * 0.2;
    const dist = (narrow ? 21 : 14.5) - s * 4;
    camera.position.set(Math.sin(ang) * dist, 1.5 - state.my * 1.0 - s * 1.0 + (narrow ? 0.8 : 0), Math.cos(ang) * dist);
    // PCでは艇を画面右に置き、左側を文字のスペースにする
    const right = tmp.set(Math.cos(ang), 0, -Math.sin(ang));
    look.set(0, narrow ? 6.4 : 3.0, 0).addScaledVector(right, narrow ? 0 : -4.6 * Math.min(camera.aspect / 1.6, 1.2));
    camera.lookAt(look);

    renderer.render(scene, camera);
    if (first) { first = false; onReady && onReady(); }
  }
  requestAnimationFrame(frame);
  return { renderer };
}
