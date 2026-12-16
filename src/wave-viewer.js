// 確認用: 北斎の大波だけを表示し、ドラッグで回して見る
import { WebGLRenderer, Scene, PerspectiveCamera, Color, SRGBColorSpace, NoToneMapping, GridHelper } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { makeGreatWave } from './hero3d.js';

const canvas = document.getElementById('c');
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = NoToneMapping;
const scene = new Scene();
scene.background = new Color('#f1ead8');
const camera = new PerspectiveCamera(40, 1, 0.1, 500);
const HOME = [0, 1, 44];
camera.position.set(...HOME);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.target.set(0, 0, 0);
const wave = makeGreatWave();
scene.add(wave);
const grid = new GridHelper(60, 30, '#c9bfa6', '#ddd3bb');
grid.position.y = -10.5;
scene.add(grid);

let playing = true, t = 0, last = performance.now();
document.getElementById('play').onclick = (e) => { playing = !playing; e.target.textContent = playing ? '一時停止' : '再生'; };
document.getElementById('home').onclick = () => { camera.position.set(...HOME); controls.target.set(0, 0, 0); };
document.getElementById('side').onclick = () => { camera.position.set(40, 4, 12); controls.target.set(0, 0, 0); };
const speed = document.getElementById('speed');

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - last) / 1000, 0.05); last = now;
  if (playing) t += dt * +speed.value;
  wave.userData.update(t + 4, false);
  controls.update();
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
