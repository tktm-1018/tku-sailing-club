// 確認用: 一から起こした北斎の大波の立体モデルだけを表示し、ドラッグで回して見る。原画を重ねて比べることもできる
import {
  WebGLRenderer, Scene, PerspectiveCamera, Color, SRGBColorSpace, NoToneMapping, GridHelper, Mesh, PlaneGeometry,
  MeshBasicMaterial, TextureLoader, Vector3,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeGreatWave3D } from './wave3d.js';
import { makeWaveFx } from './wave-fx.js';

const q = new URLSearchParams(location.hash.slice(1));
const canvas = document.getElementById('c');
const renderer = new WebGLRenderer({ canvas, antialias: !q.has('noaa'), preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const scene = new Scene();
scene.background = new Color('#f1ead8');
const camera = new PerspectiveCamera(26, 1, 0.5, 400);
// 原画とぴったり重なる視点は、波の足元と同じ海面の高さにある（だから足元は水平な平面になり、波は床にまっすぐ立つ）。
// カメラは足元の中心のまわりを回り、波全体が画面の中央に来るように「映す範囲」だけを上へずらす（MID = 画面中央に置く高さ）
const CANON = [0, 0, 46], TARGET = new Vector3(0, 0, 0), MID = 10.2;
camera.position.set(...CANON);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.target.copy(TARGET);
controls.minDistance = 12; controls.maxDistance = 120;
controls.maxPolarAngle = Math.PI / 2;                              // 床の下へは回り込まない
controls.zoomToCursor = true;                                      // 指した所へ向かって拡大する
const grid = new GridHelper(80, 40, '#c9bfa6', '#ddd3bb');
grid.material.transparent = true; grid.material.depthWrite = false;
scene.add(grid);

const $ = (id) => document.getElementById(id);
let playing = !q.has('still'), t = 0, last = performance.now(), wave = null, fx = null, overlay = null, fly = null;
let fixedT = q.has('t') ? +q.get('t') : null;                       // 確認用: 動きを決まった時刻で止めて見る
const showGrid = !q.has('nogrid'), _v = new Vector3(), _tg = new Vector3();

// カメラの位置は「足元の中心から見た向き（左右 th・上下 ph）と距離 r」で決める。ボタンでの移動は、この3つを別々に補間して回り込む
function place(s, tg) {
  camera.position.set(Math.sin(s.th) * Math.cos(s.ph), Math.sin(s.ph), Math.cos(s.th) * Math.cos(s.ph)).multiplyScalar(s.r).add(tg);
  controls.target.copy(tg); controls.update();
}
// ドラッグやホイールの勢い（慣性）を捨てる。残したままだと、ボタンで移動した先から少し流れて、正面に戻しても原画とぴったり重ならない
function settle() {
  controls.enableDamping = false; controls.update(); controls.enableDamping = true;
}
function view(yaw, pitch, dist = 46, ms = 700) {
  const to = { th: yaw * Math.PI / 180, ph: pitch * Math.PI / 180, r: dist };
  const o = camera.position.clone().sub(controls.target), r = o.length(), tg = controls.target.clone();   // いま見えている位置から出発する
  settle();
  if (!ms) { fly = null; place(to, TARGET); return; }
  const from = { th: Math.atan2(o.x, o.z), ph: Math.asin(Math.max(-1, Math.min(1, o.y / r))), r };
  const turn = ((to.th - from.th + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;   // 近い側へ回る
  fly = { from, to, turn, t0: performance.now(), ms, tg };
}
controls.addEventListener('start', () => { fly = null; });           // 自分で動かし始めたら、ボタンでの移動はやめる
function setOverlay(v) {
  if (!overlay) return;
  overlay.material.opacity = v; overlay.visible = v > 0.001;
  if ($('ov')) $('ov').value = v;
}
function setPlaying(on) {
  playing = on;
  if ($('play')) $('play').textContent = on ? '一時停止' : '再生';
  if (wave) wave.userData.uniforms.uMove.value = on ? 1 : 0;
}

makeGreatWave3D({ canon: CANON }).then((w) => {
  wave = w; scene.add(w);
  fx = makeWaveFx(w); scene.add(fx);                                 // 振り抜きに合わせて現れる水の帯としぶき
  if (String(w.userData.meta.canon) !== String(CANON)) console.warn('この立体は別の視点用に作られています', w.userData.meta.canon);
  const [sw] = w.userData.size, m = w.userData.meta;
  const tex = new TextureLoader().load(new URL('media/ukiyoe/wave-scan.jpg', document.baseURI).href);
  tex.colorSpace = SRGBColorSpace;
  overlay = new Mesh(new PlaneGeometry(sw, m.size[1] / m.ppu), new MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
  overlay.position.set(0, (m.baseY - m.size[1] / 2) / m.ppu, 0); overlay.renderOrder = 10; overlay.visible = false;
  scene.add(overlay);
  setPlaying(playing);
  if (q.has('yaw') || q.has('pitch')) view(+q.get('yaw') || 0, +q.get('pitch') || 0, +q.get('dist') || 46, 0);
  if (q.has('ov')) setOverlay(+q.get('ov'));
  if (q.has('ident')) w.userData.uniforms.uIdent.value = +q.get('ident');
  window.__wave = { wave, fx, camera, renderer, scene, controls, view, setOverlay, setPlaying, grid, canon: CANON, ready: true, setT(x) { fixedT = x; } };
});

$('play').onclick = () => setPlaying(!playing);
$('home').onclick = () => view(0, 0);
$('right').onclick = () => view(38, 6);
$('left').onclick = () => view(-38, 6);
$('side').onclick = () => view(88, 4);
$('top').onclick = () => view(0, 62);
$('back').onclick = () => view(180, 0, 52);                    // 背中は手前に張り出しているぶん大きく映るので、少し離れて全体を入れる
$('check').onclick = () => { setPlaying(false); view(0, 0); setOverlay(overlay && overlay.material.opacity > 0.01 ? 0 : 0.5); };
$('ov').oninput = (e) => { setOverlay(+e.target.value); if (+e.target.value > 0) setPlaying(false); };
const speed = $('speed');

// 検査: 正面の決まった視点から、原画の版と同じ 2304x1208 画素で描き、原画の版（泡の層＋水の層）と1画素ずつ比べる。
// いま見ているこの端末の画面描画そのものを読み取って数えるので、手元の環境でのズレの有無が分かる
const loadImage = (src) => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ng; im.src = src; });
async function selfCheck() {
  const out = $('res'), m = wave.userData.meta, [W, H] = m.size, BG = [255, 0, 255];
  out.textContent = '検査中…';
  await new Promise((r) => setTimeout(r, 30));
  const [water, foam] = await Promise.all(['media/ukiyoe/wave-water.png', 'media/ukiyoe/wave-foam.png'].map((n) => loadImage(new URL(n, document.baseURI).href)));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(water, 0, 0); cx.drawImage(foam, 0, 0);
  const exp = cx.getImageData(0, 0, W, H).data;
  // 描画: 動きを止め、補間と紙の粒を切り、背景を原画に無い色にする
  const keep = { playing, bg: scene.background.clone(), ov: overlay.material.opacity, pr: renderer.getPixelRatio() };
  setPlaying(false); setOverlay(0); grid.visible = false; scene.background.setRGB(1, 0, 1, SRGBColorSpace);   // 格子は次のコマで元に戻る
  if (fx) fx.visible = false;                                         // 水の帯としぶきも同じ（次のコマで元に戻る）
  wave.userData.exact(true);
  renderer.setPixelRatio(1); renderer.setSize(W, H, false);
  const cam = new PerspectiveCamera(), C = new Vector3(...CANON), n = 1, D = C.z;
  cam.position.copy(C); cam.updateMatrixWorld(true);
  cam.projectionMatrix.makePerspective((-W / 2 / m.ppu - C.x) * n / D, (W / 2 / m.ppu - C.x) * n / D, (m.baseY / m.ppu - C.y) * n / D, ((m.baseY - H) / m.ppu - C.y) * n / D, n, 400);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  renderer.render(scene, cam);
  const gl = renderer.getContext(), got = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, got);
  // 元に戻す
  wave.userData.exact(false); scene.background.copy(keep.bg);
  renderer.setPixelRatio(keep.pr); resize(); setOverlay(keep.ov); setPlaying(keep.playing);
  let bad = 0, worst = 0; const where = [];
  for (let y = 0; y < H; y++) {
    const gy = (H - 1 - y) * W * 4, ey = y * W * 4;                    // 読み取った画素は下の行から並んでいる
    for (let x = 0; x < W; x++) {
      const e = ey + x * 4, g = gy + x * 4, vis = exp[e + 3] >= 128 && y < m.baseY;
      const d = Math.max(Math.abs(got[g] - (vis ? exp[e] : BG[0])), Math.abs(got[g + 1] - (vis ? exp[e + 1] : BG[1])), Math.abs(got[g + 2] - (vis ? exp[e + 2] : BG[2])));
      if (d > 2) { bad++; if (where.length < 4) where.push(`(${x},${y})`); } else if (d > worst) worst = d;   // 2/255 までは色の丸めの差
    }
  }
  const total = (W * H).toLocaleString('ja-JP');
  out.textContent = bad === 0
    ? `検査結果: ${total}画素すべて原画の版と一致（不一致 0、色の丸め差は最大 ${worst}/255）`
    : `検査結果: ${total}画素のうち ${bad.toLocaleString('ja-JP')}画素が不一致（例 ${where.join(' ')}）`;
  window.__wave.check = { total: W * H, bad, worst };
}
$('test').onclick = () => { if (wave) selfCheck().catch((e) => { $('res').textContent = '検査できませんでした: ' + e.message; }); };

// 映す範囲のずらし（建築写真の「あおり」と同じ）。正面では視線が水平のままなので、原画は長方形のまま歪まずに映る。
// 見下ろすほど波の背丈は画面上で縮むので、ずらしも同じ割合で小さくする
let shiftK = 0, shiftPx = null;
function applyShift(force) {
  const f = camera.getWorldDirection(_v), px = Math.round(shiftK * Math.sqrt(Math.max(0, 1 - f.y * f.y)) * innerHeight * 100) / 100;
  if (!force && px === shiftPx) return;
  shiftPx = px;
  camera.setViewOffset(innerWidth, innerHeight, 0, -px, innerWidth, innerHeight);
}
function resize() {
  // 画面の縦半分に映る高さ（距離46のとき）。大波のまわりを走る水の帯と流線まで入るよう、波そのものより一回り広く取る
  const w = innerWidth, h = innerHeight, half = Math.max(13.4, 23.6 / (w / h));
  renderer.setSize(w, h, false); camera.aspect = w / h;
  camera.fov = 2 * Math.atan(half / 46) * 180 / Math.PI;
  shiftK = MID / (2 * half);
  applyShift(true);
}
addEventListener('resize', resize); resize();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (playing) t += dt * +speed.value;
  if (fly) {
    const k = Math.min((now - fly.t0) / fly.ms, 1), e = k * k * (3 - 2 * k), a = fly.from, b = fly.to;
    const s = k >= 1 ? b : { th: a.th + fly.turn * e, ph: a.ph + (b.ph - a.ph) * e, r: a.r + (b.r - a.r) * e };
    place(s, _tg.lerpVectors(fly.tg, TARGET, e));
    if (k >= 1) fly = null;
  }
  if (wave) {
    const tt = fixedT == null ? t + 4 : fixedT;
    wave.userData.update(tt, false);
    fx.userData.setView(renderer.domElement.height, camera.fov);
    fx.userData.update(tt, false);
  }
  controls.update();
  applyShift(false);
  // 床の格子は、真横（床と同じ高さ）から見ると1本の線に重なるので、見下ろす角度が付くにつれて現れる
  const down = -camera.getWorldDirection(_v).y, op = Math.min(Math.max((down - 0.012) / 0.08, 0), 1);
  grid.material.opacity = op * op * (3 - 2 * op); grid.visible = showGrid && op > 0.01;
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
