// 確認用: 一から起こした470級ヨットの立体モデルだけを表示し、ドラッグで回して見る（下からも見られる）
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, SRGBColorSpace, NeutralToneMapping, PCFShadowMap, PMREMGenerator,
  HemisphereLight, DirectionalLight, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, Mesh, CircleGeometry, DoubleSide, FrontSide, Vector3, Box3,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { loadDinghy470 } from './dinghy470.js';

const q = new URLSearchParams(location.hash.slice(1));
const $ = (id) => document.getElementById(id);
const canvas = $('c'), bar = document.querySelector('.bar'), hint = document.querySelector('.hint');
const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(q.has('pr') ? +q.get('pr') : Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NeutralToneMapping;                              // 白い船体が白飛びしないよう、明るい所だけをなだらかに抑える
renderer.shadowMap.enabled = !q.has('noshadow'); renderer.shadowMap.type = PCFShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new Scene();
scene.background = new Color('#f1ead8');
// 写り込み用のまわりの景色（白い部屋）。その場で作るので、外から何も読み込まない
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.7;
pmrem.dispose();
scene.add(new HemisphereLight('#ffffff', '#cfc5ad', 0.55));
// 主な光は、左舷の前の上から（帆の影がデッキと船の中に落ちる）
const key = new DirectionalLight('#fff3e0', 2.3);
key.position.set(8.5, 13, -8); key.target.position.set(2.3, 2.6, 0);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -5.5, right: 5.5, top: 5.5, bottom: -5.5, near: 2, far: 40 });
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012;
scene.add(key, key.target);

const camera = new PerspectiveCamera(30, 1, 0.05, 300);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.minDistance = 0.35; controls.maxDistance = 60;
controls.zoomToCursor = true;                                          // 指した所へ向かって拡大する

let boat = null, lid = null, fly = null, dirty = true, wind = q.has('wind'), t = 0, last = performance.now();
let boomDeg = 9, rudderDeg = 0, widthBoat = 3, widthCrew = 3;
const CENTRE = new Vector3(2.3, 3.0, 0), SIZE = new Vector3(5, 8, 3), _tg = new Vector3();
const TAN = Math.tan(15 * Math.PI / 180);
// 全体が画面に入る距離（下の操作の帯と上の説明に隠れないぶんだけを使う）
function fitDist(wide = 0.5) {
  const w = innerWidth, h = innerHeight - bar.offsetHeight - 16 - hint.offsetHeight - 12;
  const halfW = (SIZE.x * wide + SIZE.z * (1 - wide)) * 0.5 + 0.5;       // 向きによって横幅が変わる（wide: 1 = 真横から, 0 = 前後から）
  return Math.max((SIZE.y * 0.5 + 0.35) / (TAN * h / innerHeight), halfW / (TAN * w / innerHeight));
}
const tall = () => innerWidth < innerHeight;
// 幅（または高さ）half（m）が画面に入る距離。vertical: 画面の縦に入れる
function fitLen(half, vertical) {
  const h = innerHeight - bar.offsetHeight - 16 - hint.offsetHeight - 12;
  return half / (TAN * (vertical ? h : innerWidth) / innerHeight);
}
// カメラの位置は「見る点から見た向き（左右 th・上下 ph）と距離 r」で決める。th = 0 は右舷の真横、180 は左舷の真横、90 は船首の前
function place(s, tg) {
  camera.position.set(Math.sin(s.th) * Math.cos(s.ph), Math.sin(s.ph), Math.cos(s.th) * Math.cos(s.ph)).multiplyScalar(s.r).add(tg);
  controls.target.copy(tg); controls.update(); dirty = true;
}
function settle() { controls.enableDamping = false; controls.update(); controls.enableDamping = true; }   // ドラッグの勢いを捨てる
const VIEWS = {
  home: () => ({ th: 148, ph: 10, r: fitDist(0.75), tg: CENTRE }),
  port: () => ({ th: 180, ph: 3, r: fitDist(1), tg: CENTRE }),
  stbd: () => ({ th: 0, ph: 3, r: fitDist(1), tg: CENTRE }),
  bow: () => ({ th: 90, ph: 4, r: fitDist(0), tg: CENTRE }),
  stern: () => ({ th: -90, ph: 6, r: fitDist(0), tg: CENTRE }),
  // 真上から: 横長の画面では船首を右、縦長の画面では船首を上にして、長さいっぱいに映す
  top: () => (tall() ? { th: -90, ph: 89, r: Math.max(11, fitLen(3.0, true)), tg: new Vector3(2.35, 0.5, 0.1) }
    : { th: 0, ph: 89, r: Math.max(11, fitLen(3.0, false)), tg: new Vector3(2.35, 0.5, 0.1) }),
  cockpit: () => ({ th: -128, ph: 40, r: Math.max(5.6, fitLen(1.85, false)), tg: new Vector3(1.75, 0.3, 0.05) }),
  // シート: 乗員がいるときは、スキッパーの背中に隠れないよう、左舷の斜め後ろの上から見る（舵とメインシートを持つ手、クルーの持つジブシートまで入る）
  ropes: () => (boat && boat.getCrew()
    ? { th: -122, ph: 40, r: Math.max(3.9, fitLen(1.3, false)), tg: new Vector3(2.2, 0.55, -0.35) }
    : { th: -165, ph: 20, r: Math.max(2.6, fitLen(0.95, false)), tg: new Vector3(2.15, 0.62, 0.05) }),
  under: () => ({ th: 160, ph: -28, r: Math.max(8, fitLen(2.9, false)), tg: new Vector3(2.35, -0.3, 0) }),
};
function view(spec, ms = 700) {
  const v = typeof spec === 'string' ? VIEWS[spec]() : spec;
  const to = { th: v.th * Math.PI / 180, ph: v.ph * Math.PI / 180, r: v.r }, tgTo = v.tg.clone();
  settle();
  if (!ms) { fly = null; place(to, tgTo); return; }
  const o = camera.position.clone().sub(controls.target), r = o.length();          // いま見えている位置から出発する
  const from = { th: Math.atan2(o.x, o.z), ph: Math.asin(Math.max(-1, Math.min(1, o.y / r))), r };
  const turn = ((to.th - from.th + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;   // 近い側へ回る
  fly = { from, to, turn, t0: performance.now(), ms, tg0: controls.target.clone(), tg1: tgTo };
}
controls.addEventListener('start', () => { fly = null; });             // 自分で動かし始めたら、ボタンでの移動はやめる
controls.addEventListener('change', () => { dirty = true; });

// 見た目（スタジオで撮ったような、白い艇と色つきのロープ）
function materials(tex) {
  // 塗装の面は頂点の色で塗る。つやは色の明るさから決める（白い船体・デッキはつやあり、ロープや黒い部品はつや消し）
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0 });
  paint.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_COLOR
  roughnessFactor = mix(0.86, 0.3, smoothstep(0.55, 0.8, dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722))));
#endif`);
  };
  const metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 1 });
  const sail = (map, side) => new MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, side });
  return {
    paint, metal, skin: paint,                                                  // 乗員の顔と手も、頂点の色のまま塗る
    sail_main_s: sail(tex.sail_main_s, FrontSide), sail_main_p: sail(tex.sail_main_p, FrontSide), sail_jib: sail(tex.sail_jib, DoubleSide),
    mask: new MeshBasicMaterial({ colorWrite: false, side: DoubleSide }),      // 水面を船の中に描かないための見えないふた（奥行きだけ書く）
  };
}
// 水面（浮かんだときの喫水の目安）。丸い板で、縁へ向かって消えていく
const water = new Mesh(new CircleGeometry(22, 72), new ShaderMaterial({
  transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uColor: { value: new Color('#1d3f75') } },
  vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uColor; varying vec2 vP;
void main() {
  gl_FragColor = vec4(uColor, 0.36 * (1.0 - smoothstep(0.3, 1.0, length(vP) / 22.0)));
  #include <colorspace_fragment>
}`,
}));
water.rotation.x = -Math.PI / 2; water.visible = false; water.renderOrder = 5;
scene.add(water);

function pose() {
  if (!boat) return;
  const sway = wind ? Math.sin(t * 0.8) * 2.2 + Math.sin(t * 2.3) * 0.6 : 0;      // 風を入れると、ブームが少し出入りする
  boat.setBoom((boomDeg + sway) * Math.PI / 180);
  boat.setRudder(rudderDeg * Math.PI / 180);
  boat.flutter(t, wind ? 0.014 : 0);
  renderer.shadowMap.needsUpdate = true; dirty = true;
}
const press = (id, on) => $(id).setAttribute('aria-pressed', on ? 'true' : 'false');
function setSails(show) {
  boat.meshes.forEach((e) => { if (e.kind === 'sail') e.mesh.visible = show; });
  press('sails', !show); renderer.shadowMap.needsUpdate = true; dirty = true;
}
function setWater(on) { water.visible = on; if (lid) lid.visible = on; press('water', on); dirty = true; }
// 乗員の人形（スキッパーとクルー）を乗せる・降ろす。乗せると、トラピーズに出たクルーのぶんだけ横幅が広がるので、映す範囲も合わせる
function setCrew(on) {
  boat.setCrew(on);
  SIZE.z = boat.getCrew() ? widthCrew : widthBoat;
  press('crew', boat.getCrew()); renderer.shadowMap.needsUpdate = true; dirty = true;
}
function setWind(on) { wind = on; press('wind', on); pose(); }

loadDinghy470(new URL('models/dinghy470.model.js', document.baseURI).href).then((d) => {
  boat = d;
  const mats = materials(d.textures(renderer.capabilities.getMaxAnisotropy(), () => { dirty = true; }));   // 帆の絵が届いたら描き直す
  d.meshes.forEach((e) => {
    e.mesh.material = mats[e.slot];
    if (e.kind === 'mask') { e.mesh.renderOrder = 1; e.mesh.visible = false; lid = e.mesh; } else e.mesh.castShadow = e.mesh.receiveShadow = true;
  });
  scene.add(d.root);
  // 映す範囲: 見る中心は艇だけの大きさから決める（乗員を乗せ降ろししても動かない）。横幅は、乗員がいるときは乗員まで入る幅にする
  d.setCrew(false);
  d.root.updateMatrixWorld(true);
  const box = new Box3(), all = new Box3();
  d.root.traverseVisible((o) => { if (o.isMesh && o.visible) box.expandByObject(o); });
  box.getCenter(CENTRE); box.getSize(SIZE);
  all.setFromObject(d.root);
  widthBoat = SIZE.z; widthCrew = 2 * Math.max(CENTRE.z - all.min.z, all.max.z - CENTRE.z);
  if (!d.meta.hasCrew) $('crew').hidden = true;
  setCrew(!q.has('nocrew'));
  water.position.set(CENTRE.x, d.meta.waterline, CENTRE.z);
  boomDeg = q.has('boom') ? +q.get('boom') : Math.round(d.meta.boomAngle * 180 / Math.PI);
  $('boom').value = boomDeg;
  if (q.has('rudder')) { rudderDeg = +q.get('rudder'); $('rudder').value = rudderDeg; }
  resize(); pose();
  if (q.has('nosail')) setSails(false);
  if (q.has('water')) setWater(true);
  press('wind', wind);
  if (q.has('yaw') || q.has('pitch') || q.has('view')) {
    const b = VIEWS[q.get('view') || 'home']();
    view({ th: q.has('yaw') ? +q.get('yaw') : b.th, ph: q.has('pitch') ? +q.get('pitch') : b.ph, r: q.has('dist') ? +q.get('dist') : b.r,
      tg: q.has('tx') ? new Vector3(+q.get('tx'), +q.get('ty'), +q.get('tz')) : b.tg }, 0);
  } else view('home', 0);
  $('msg').textContent = '';
  window.__boat = { ready: true, dinghy: d, camera, controls, renderer, scene, view, mats, setSails, setWater, setWind, setCrew };
}).catch((e) => { console.error(e); $('msg').textContent = 'モデルを読み込めませんでした'; });

for (const id of Object.keys(VIEWS)) $(id).onclick = () => { if (boat) view(id); };
$('sails').onclick = () => { if (boat) setSails($('sails').getAttribute('aria-pressed') === 'true'); };
$('crew').onclick = () => { if (boat) setCrew(!boat.getCrew()); };
$('water').onclick = () => setWater(!water.visible);
$('wind').onclick = () => { if (boat) setWind(!wind); };
$('boom').oninput = (e) => { boomDeg = +e.target.value; pose(); };
$('rudder').oninput = (e) => { rudderDeg = +e.target.value; pose(); };

// 下の操作の帯に隠れないよう、映す範囲を少し上へずらす
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  const shift = Math.round((bar.offsetHeight + 16 - hint.offsetHeight - 12) / 2);
  camera.setViewOffset(w, h, 0, shift, w, h);
  camera.updateProjectionMatrix(); dirty = true;
}
addEventListener('resize', resize); resize();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (wind && boat) { t += dt; pose(); }
  if (fly) {
    const k = Math.min((now - fly.t0) / fly.ms, 1), e = k * k * (3 - 2 * k), a = fly.from, b = fly.to;
    const s = k >= 1 ? b : { th: a.th + fly.turn * e, ph: a.ph + (b.ph - a.ph) * e, r: a.r + (b.r - a.r) * e };
    place(s, _tg.lerpVectors(fly.tg0, fly.tg1, e));
    if (k >= 1) fly = null;
  }
  controls.update();
  if (!dirty) return;
  dirty = false;
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
