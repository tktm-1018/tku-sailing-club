// 大波の「一振り」に合わせて現れる、版画の絵柄の水の帯としぶき。
// 剣を振った軌跡に沿って水が流れるアニメの演出（水の帯・太い墨の輪郭・弾けるしぶき）を、北斎の波の絵柄で描く。絵はすべてここで描いたもの。
// 帯もしぶきも、大波と同じ「原画の上の位置（px）＋奥行き」で形を持ち、同じ骨組みの式（WAVE_DEFORM）で動くので、大波にぴったり付いていく。
// 1秒に12コマで描き替える（手描きのコマ送り）。止めているとき（uMove = 0）と、実写風の見え方では描かない
import { Group, Mesh, Points, ShaderMaterial, BufferGeometry, BufferAttribute, CatmullRomCurve3, Vector3, Sphere, DoubleSide } from 'three';
import { WAVE_DEFORM, BEAT } from './wave3d.js';

const STEP = 12;                                           // コマ送りの速さ（1秒あたりのコマ数）
const PAL_GLSL = `
  const vec3 LINE = vec3(0.0903, 0.1412, 0.2510), NAVY = vec3(0.1176, 0.2275, 0.3922), MID = vec3(0.1843, 0.3961, 0.5882), PALE = vec3(0.6627, 0.7765, 0.8275), CREAM = vec3(0.9647, 0.9451, 0.8784);
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float h11(float n) { return fract(sin(n * 127.1 + 0.37) * 43758.5453); }
  vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }`;

// 通り道（原画のpx・奥行き）。BACK = 海から立ち上がって大波の背をなぞり、波頭を越えて、爪の前で巻き込む道。
// FACE = えぐれた波面の縞に沿って、下から波頭の裏へ駆け上がる道（空洞の中心のまわりの円弧）
const BACK = [[-430, 1015, 0.2], [-200, 885, 0.3], [-40, 762, 0.3], [67, 653, 0.4], [200, 608, 0.4], [338, 542, 0.5], [445, 430, 0.5], [538, 329, 0.6],
  [638, 250, 0.7], [738, 164, 0.8], [850, 103, 0.9], [960, 30, 1.0], [1070, -16, 1.2], [1183, -55, 1.4], [1295, -64, 1.7], [1398, -85, 2.0],
  [1512, -86, 2.4], [1640, -40, 3.0], [1760, 10, 3.6], [1880, 110, 4.3], [2010, 230, 5.0], [2130, 340, 5.7], [2230, 500, 6.3], [2250, 680, 6.8],
  [2170, 830, 7.1], [2030, 900, 7.3], [1900, 850, 7.4], [1850, 760, 7.4]];
const FACE = [-42, -30, -18, -6, 6, 18, 30, 42, 54, 66, 76].map((a) => [1712 - 590 * Math.cos(a * Math.PI / 180), 840 - 590 * Math.sin(a * Math.PI / 180), 0.9]);
// 帯と線。kind: 0 = 水の帯（藍の水・白い泡と爪・墨の輪郭）、1 = 墨の流線（振り抜きの速さを見せる細い弧）、2 = 白い太刀筋（波面を走る泡の弧）。
// off = 道から外側へずらす量（px）、half = 半幅（px）、u = 道のどこからどこまでを使うか、lead = 振り抜きの何秒前に走り出すか、
// sweep = 頭が端から端まで走る秒、fade = 尾が消え始める秒、gone = 消え終わる秒（どれも走り出してからの秒）。
// main = 主役（ページの文字を避けるとき、根元は送っても、帯ごと引っ込めることはしない）
const RIBBONS = [
  { kind: 0, path: BACK, off: 26, half: 124, u: [0, 1], lead: 0.08, sweep: 0.42, fade: 0.34, gone: 1.30, seed: 0.13, main: true },
  { kind: 0, path: BACK, off: 214, half: 58, u: [0.10, 0.86], lead: 0.0, sweep: 0.40, fade: 0.26, gone: 0.95, seed: 0.57 },
  { kind: 1, path: BACK, off: 318, half: 9, u: [0.26, 0.80], lead: 0.12, sweep: 0.26, fade: 0.16, gone: 0.50, seed: 0.41 },
  { kind: 1, path: BACK, off: 392, half: 6, u: [0.42, 0.93], lead: 0.06, sweep: 0.26, fade: 0.20, gone: 0.58, seed: 0.77 },
  { kind: 2, path: FACE, off: 0, half: 30, u: [0, 1], lead: 0.02, sweep: 0.22, fade: 0.14, gone: 0.46, seed: 0.29 },
];

// 通り道の点をなめらかな曲線にする。手で置いた点のわずかなガタつきは、道から大きく外へずらした線ほど目立つので、
// 細かく取り直してから前後をならす（両端は動かさない）
function smoothCurve(path, zk) {
  const raw = new CatmullRomCurve3(path.map(([x, y, z]) => new Vector3(x, y, z * zk)), false, 'centripetal').getSpacedPoints(240);
  let p = raw;
  for (let k = 0; k < 40; k++) p = p.map((q, i) => (i === 0 || i === p.length - 1 ? q : new Vector3().addVectors(p[i - 1], p[i + 1]).multiplyScalar(0.25).addScaledVector(q, 0.5)));
  return new CatmullRomCurve3(p, false, 'centripetal');
}

export function makeWaveFx(wave, { mobile = false } = {}) {
  const { uniforms, meta, live } = wave.userData, { D } = live;
  const [W] = meta.size, PPU = meta.ppu, BASEY = meta.baseY, ZS = meta.zs, CX = W / 2;
  const g = new Group();
  const bound = new Sphere(new Vector3(0, BASEY / PPU / 2, 0), 30);
  // 原画の上の位置（px）と奥行きから、決まった視点からの視線に沿って立体の位置を決める（大波の面と同じ）
  const PLACE = `
    vec3 place(vec3 e) {
      vec3 p0 = vec3((e.x - ${CX}.0) / ${PPU}, (${BASEY}.0 - e.y) / ${PPU}, 0.0);
      return uCanon + (1.0 - e.z / uCanon.z) * (p0 - uCanon);
    }`;

  // ---- 水の帯 ----
  const ribbons = RIBBONS.map((def) => {
    const curve = smoothCurve(def.path, PPU);
    const n = def.kind ? 96 : 160, pts = [], pos = new Float32Array((n + 1) * 6), uv = new Float32Array((n + 1) * 4), idx = [];
    for (let i = 0; i <= n; i++) pts.push(curve.getPointAt(def.u[0] + (def.u[1] - def.u[0]) * i / n));
    let len = 0;
    for (let i = 0; i <= n; i++) {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n)], p = pts[i];
      let tx = b.x - a.x, ty = b.y - a.y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      if (i) len += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
      // 進む向きの左手（画面で見て外側）が泡の側（v = +1）
      const nx = ty, ny = -tx;
      const o1 = def.off + def.half, o2 = def.off - def.half;
      pos.set([p.x + nx * o1, p.y + ny * o1, p.z / PPU, p.x + nx * o2, p.y + ny * o2, p.z / PPU], i * 6);
      uv.set([i / n, 1, i / n, -1], i * 4);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(pos, 3));
    geo.setAttribute('aUV', new BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.boundingSphere = bound;
    const U = {
      ...uniforms, uHead: { value: 0 }, uTail: { value: 0 }, uLen: { value: len }, uHalf: { value: def.half }, uSeed: { value: def.seed }, uKind: { value: def.kind }, uThin: { value: 1 },
    };
    const mat = new ShaderMaterial({
      uniforms: U, side: DoubleSide, transparent: true, depthWrite: false,
      vertexShader: `
        uniform float uTime, uMove;
        uniform vec3 uCanon;
        attribute vec2 aUV;
        varying vec2 vUV;
        ${WAVE_DEFORM}
        ${PLACE}
        void main() {
          vUV = aUV;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(place(waveDeformK(position.xy, position.z, uTime, uMove, 0.0)), 1.0);
        }`,
      fragmentShader: `
        uniform float uHead, uTail, uLen, uHalf, uSeed, uFlow, uGrain, uKind, uThin;
        varying vec2 vUV;
        ${PAL_GLSL}
        void put(vec3 col, float alpha) {
          gl_FragColor = vec4(col * (1.0 + uGrain * (0.07 * grain(floor(gl_FragCoord.xy / 2.0)) - 0.05)), alpha);
        }
        void main() {
          float span = max(uHead - uTail, 1e-4), q = (vUV.x - uTail) / span;        // 0 = 尾、1 = 頭
          if (q <= 0.0 || q >= 1.0) discard;
          float fs = floor(uFlow * ${STEP}.0), fl = fs / ${STEP}.0;                  // コマの番号と、流れた量
          float sx = vUV.x * uLen;                                                  // 道のりに沿った位置（px）
          float y = vUV.y * uHalf, px = max(fwidth(y), 0.5);
          float xs = sx - fl * 380.0 + uSeed * 911.0;                              // 模様は帯の中を先へ流れる
          // 帯の半幅: 三日月の形。尾へ長く細り、頭は爪の先のようにとがる
          float w = uHalf * uThin * pow(sin(3.14159 * pow(q, 1.3)), 0.75) * (0.95 + 0.05 * sin(sx * 0.011 - fl * 5.0));   // uThin: 消えぎわに全体が細る
          if (w < 0.6) discard;
          if (uKind > 0.5) {
            // 墨の流線は墨一色の細い三日月。白い太刀筋は、墨の輪郭の中が白く、芯に水色の線が1本通る
            float dE = w - abs(y), aL = smoothstep(-px, px, dE);
            if (aL < 0.004) discard;
            vec3 cL = lin(LINE);
            if (uKind > 1.5) {
              cL = mix(cL, lin(CREAM), smoothstep(4.5 - px, 4.5 + px, dE));
              cL = mix(cL, lin(PALE), (1.0 - smoothstep(1.6 - px, 1.6 + px, abs(y + 0.2 * w))) * step(11.0, dE) * step(0.2, sin(xs * 0.02)));
            }
            put(cL, aL);
            #include <colorspace_fragment>
            return;
          }
          float bot = -w, top = w * (0.96 + 0.04 * sin(xs * 0.017 + 1.3 * sin(xs * 0.0061)));   // 内側の縁と、外側の縁（ゆるく波打つ）
          float dOut = min(top - y, y - bot);                                      // 帯の輪郭までの距離（内側が正）
          float alpha = smoothstep(-px, px, dOut);
          // 尾は3本の墨の線にほどけて消える
          float yn = y / w, th = mix(0.05, 0.40, smoothstep(0.0, 0.34, q));
          alpha *= 1.0 - smoothstep(th - px / w, th + px / w, abs(yn - 0.66 * floor(yn / 0.66 + 0.5)));
          if (alpha < 0.004) discard;
          float body = smoothstep(0.16, 0.34, q);                                  // 0 = ほどけた線の所、1 = 帯の所
          // 泡: 外側の縁に沿う白い帯から、進む向きへ倒れかかった爪が藍の水の上へ垂れる（高さがコマごとに少し変わる＝手描きの揺れ）。
          // 爪は根元から先へ行くほど前へずらしてあるので、鉤の形になる
          float fbase = top - 0.42 * w, hT = 0.62 * w, h = (fbase - y) / hT;        // 泡の帯の下の線、爪の長さ、爪の根元からの深さ（0〜1）
          float X = xs / 150.0 + 0.45 * sin(xs * 0.0037) - 0.58 * pow(clamp(h, 0.0, 1.0), 1.5), ci = floor(X), cu = fract(X);
          float T = pow(max(sin(3.14159 * cu), 0.0), 0.45) * (0.5 + 0.5 * h11(ci * 1.9 + uSeed)) * (0.9 + 0.1 * sin(ci * 1.7 + fs * 2.3));
          float ft = T - h, dTooth = ft / max(fwidth(ft), 1e-5) * px;               // 爪の輪郭までの距離（内側が正、px）
          float dFoam = max(y - fbase, dTooth) - (1.0 - body) * 400.0;              // 泡（帯＋爪）の縁までの距離。尾のほどけた所には泡を描かない
          // 水の帯: 藍の地に、縹の流れ筋（先が太く尾を引く）と水色の細い筋
          vec3 col = lin(NAVY);
          float bh = max(fbase - 0.5 * hT - bot, 1.0);
          for (int i = 0; i < 2; i++) {
            float fi = float(i), a = xs / 270.0 + fi * 0.37 + uSeed, xq = fract(a) / (0.6 + 0.3 * h11(floor(a) + fi * 7.0));
            float hw = bh * 0.15 * pow(min(xq, 1.0), 0.75) * (1.0 - smoothstep(0.8, 1.0, xq));
            col = mix(col, lin(MID), (1.0 - smoothstep(hw - px, hw + px, abs(y - bot - bh * (0.30 + 0.40 * fi)))) * step(1.0, hw));
          }
          col = mix(col, lin(PALE), (1.0 - smoothstep(1.5 - px, 1.5 + px, abs(y - bot - bh * 0.12))) * step(0.3, sin(xs * 0.0043 + 1.3) + 0.5));
          // 爪の下に散る白い粒
          float cell = floor(xs / 52.0), cx = (fract(xs / 52.0) - 0.5) * 52.0;
          float cy = bot + bh * (0.25 + 0.75 * h11(cell * 1.3 + uSeed)), rad = 3.5 + 4.0 * h11(cell * 2.1 + 4.0);
          col = mix(col, lin(CREAM), (1.0 - smoothstep(rad - px, rad + px, length(vec2(cx, y - cy)))) * step(0.5, h11(cell * 3.7 + 1.0)) * step(rad + 9.0, cy - bot));
          // 泡: 縁に墨の線、帯の中と爪の後ろ側に水色の影、爪の中に巻きの線
          col = mix(col, lin(LINE), smoothstep(-4.5 - px, -4.5 + px, dFoam));
          col = mix(col, lin(CREAM), smoothstep(-px, px, dFoam));
          float inFoam = smoothstep(0.0, 2.0 * px, dFoam);
          vec2 lob = vec2((cu - 0.30) / 0.25, (h + 0.17) / 0.21);                   // 爪の付け根の後ろ側の、丸い影
          col = mix(col, lin(PALE), (1.0 - smoothstep(0.85, 1.0, dot(lob, lob))) * step(0.3, h11(ci * 2.7 + 5.0)) * inFoam * step(34.0, w));
          col = mix(col, lin(PALE), (1.0 - smoothstep(0.28, 0.34, cu)) * smoothstep(0.12, 0.2, ft) * step(0.0, h) * inFoam * step(28.0, hT));
          float curlLine = 1.0 - smoothstep(1.8 - px, 1.8 + px, abs(dTooth - 0.30 * hT * T));
          col = mix(col, lin(LINE), curlLine * smoothstep(0.5, 0.58, cu) * (1.0 - smoothstep(0.82, 0.88, cu)) * step(0.3, h) * step(34.0, hT));
          // 太い墨の輪郭。ほどけた線の所は墨一色
          col = mix(lin(LINE), col, smoothstep(7.0 - px, 7.0 + px, dOut) * smoothstep(0.08, 0.30, th));
          put(col, alpha);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new Mesh(geo, mat); mesh.frustumCulled = true; mesh.renderOrder = 4; mesh.visible = false;
    g.add(mesh);
    return { def, mesh, U, pos, n, from: 0 };
  });

  // 文字を避ける: 帯が、画面の上で「空けておく長方形」（見出しやメニューの文字）に掛かるときの逃げ方。
  // 根元の側（道のりの前半）で掛かるなら、掛からなくなる所まで根元を先へ送る。先の側で掛かるなら、根元を送っても避けられないので、
  // その一振りでは帯ごと引っ込める（主役の帯だけは引っ込めずに残す）。
  // 帯の両縁の点を、止まっているときの位置で画面に映して調べる（振り抜きで帯は右上へ動くので、止まった位置で調べれば足りる）。
  // 帯は根元ほど細いので、根元を送るたびに「その根元から始めたときの太さ」で測り直し、掛からなくなるまで繰り返す
  const canon = uniforms.uCanon.value, _a = new Vector3(), _b = new Vector3();
  const rest = (pos, i, out) => {
    const z = pos[i + 2], k = 1 - z / canon.z;
    return out.set(canon.x + k * ((pos[i] - CX) / PPU - canon.x), canon.y + k * ((BASEY - pos[i + 1]) / PPU - canon.y), z).applyMatrix4(g.matrixWorld);
  };
  // 根元から道のりの割合 v の所での、帯の太さ（半幅に対する割合）の上限。頭が走っている途中のコマほど、太い所が根元に近い。
  // いちばん根元に近いのは最初のコマ（頭がまだ first の所）なので、その形で見積もる。0.5867 = 帯がいちばん太くなる所
  const girth = (v, first) => Math.sin(Math.PI * Math.min(v / first, 0.5867) ** 1.3) ** 0.75;
  function clearFrom(r, camera, rects) {                             // 返すのは、根元を送る先（道のりの割合）。1 = 帯ごと引っ込める
    const { pos, n, def } = r, HALF = Math.floor(n * 0.5);
    const first = 1 - (1 - Math.min(1 / (STEP * def.sweep), 1)) ** 2.4;
    if (!r.scr) r.scr = new Float32Array((n + 1) * 4);
    const scr = r.scr;
    for (let i = 0; i <= n; i++) {                                   // 帯の中心と、中心から外側の縁までの向き（画面の座標）
      rest(pos, i * 6, _a).project(camera); rest(pos, i * 6 + 3, _b).project(camera);
      const ok = Math.abs(_a.z) <= 1 && Math.abs(_b.z) <= 1;
      scr.set(ok ? [(_a.x + _b.x) / 2, (_a.y + _b.y) / 2, (_a.x - _b.x) / 2, (_a.y - _b.y) / 2] : [9, 9, 0, 0], i * 4);
    }
    let from = 0;
    for (let pass = 0; pass < 12; pass++) {
      let last = -1;
      for (let i = Math.ceil(from * n); i <= n; i++) {
        const h = girth((i / n - from) / (1 - from), first), cx = scr[i * 4], cy = scr[i * 4 + 1], hx = scr[i * 4 + 2] * h, hy = scr[i * 4 + 3] * h;
        hit: for (let t = -1; t <= 1; t += 0.5) {
          const x = cx + hx * t, y = cy + hy * t;
          for (const q of rects) if (x > q[0] && x < q[2] && y > q[1] && y < q[3]) { last = i; break hit; }
        }
        if (last > HALF) break;
      }
      if (last < 0) break;
      if (last > HALF) {                                             // 先の側で掛かる
        if (!def.main) return 1;
        // 主役の帯は残す。根元の側だけ、掛からなくなる所まで送る
        let low = -1;
        for (let i = HALF; i >= Math.ceil(from * n) && low < 0; i--) {
          const h = girth((i / n - from) / (1 - from), first), cx = scr[i * 4], cy = scr[i * 4 + 1], hx = scr[i * 4 + 2] * h, hy = scr[i * 4 + 3] * h;
          for (let t = -1; t <= 1 && low < 0; t += 0.5) {
            const x = cx + hx * t, y = cy + hy * t;
            for (const q of rects) if (x > q[0] && x < q[2] && y > q[1] && y < q[3]) { low = i; break; }
          }
        }
        if (low < 0) break;
        last = low;
      }
      const next = Math.min((last + 1) / n, 0.9);
      if (next <= from) break;
      from = next;
    }
    return from;
  }

  // ---- 弾けるしぶき: 振り抜きの瞬間に、爪の縁から巻き込みの向きへ飛ぶ白い粒（墨の輪郭つき）。位置は時刻から直接決める ----
  let seed = 1831;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const nv = D.xy.length / 2, inF = new Uint8Array(nv), cand = [];
  for (const i of D.idxF) inF[i] = 1;
  for (let i = 0; i < nv; i++) {
    if (!inF[i]) continue;
    const x = D.xy[2 * i] / meta.xyScale, y = D.xy[2 * i + 1] / meta.xyScale;
    if (x > 1500 && y < 960 && (D.zo[i] - D.zu[i]) / ZS < 0.08) cand.push([x, y, D.zo[i] / ZS]);   // 波頭と爪の輪郭（殻の厚みがゼロの所）
  }
  const NB = cand.length ? (mobile ? 90 : 160) : 0, e = new Float32Array(NB * 3), sd = new Float32Array(NB * 4);
  for (let i = 0; i < NB; i++) { e.set(cand[Math.floor(rnd() * cand.length)], i * 3); sd.set([rnd(), rnd(), rnd(), rnd()], i * 4); }
  const bgeo = new BufferGeometry();
  bgeo.setAttribute('position', new BufferAttribute(e, 3));
  bgeo.setAttribute('aSeed', new BufferAttribute(sd, 4));
  bgeo.boundingSphere = bound;
  const BU = { ...uniforms, uBeatS: { value: 9 }, uPx: { value: 800 }, uSea: { value: BASEY } };
  const burst = new Points(bgeo, new ShaderMaterial({
    uniforms: BU, transparent: true, depthWrite: false,
    vertexShader: `
      uniform float uTime, uMove, uBeatS, uPx, uSea;
      uniform vec3 uCanon;
      attribute vec4 aSeed;
      varying float vA, vPx, vKind;
      varying vec3 vDir;
      ${WAVE_DEFORM}
      ${PLACE}
      void main() {
        vec3 e = waveDeform(position.xy, position.z, uTime, uMove);
        vec2 rc = position.xy - vec2(1712.0, 840.0); rc /= max(length(rc), 1.0);
        // 爪の先ほど遅れて弾ける（力が波頭から爪の先へ走るので）
        float ang = atan(rc.y, rc.x), delay = 0.10 + 0.10 * smoothstep(-1.6, 0.4, ang) + 0.10 * aSeed.x, life = 0.75 + 0.8 * aSeed.y;
        float tau = floor((uBeatS - delay) * ${STEP}.0) / ${STEP}.0, ph = tau / life;
        // 巻き込みの向き（空洞の中心のまわり）へ勢いよく飛び出し、すぐに勢いが落ちて、弧を描いて落ちる
        vec2 v0 = vec2(-rc.y, rc.x) * (420.0 + 980.0 * aSeed.z) + rc * (140.0 + 460.0 * aSeed.w) + vec2(150.0, -240.0 * aSeed.w);
        float drag = (1.0 - exp(-2.4 * max(tau, 0.0))) / 2.4;
        vec2 tp = e.xy + v0 * drag + vec2(0.0, 360.0 * tau * tau);
        vec2 vel = v0 * exp(-2.4 * max(tau, 0.0)) + vec2(0.0, 720.0 * tau);       // いまの速さ（px/秒）。しずくはこの向きに尾を引く
        vDir = vec3(vel / max(length(vel), 1.0), clamp(length(vel) / 900.0, 0.12, 1.0));
        vec4 mv = modelViewMatrix * vec4(place(vec3(tp, e.z + 0.3 + 1.6 * aSeed.w * tau)), 1.0);
        gl_Position = projectionMatrix * mv;
        float size = (0.20 + 0.42 * aSeed.x * aSeed.x) * (1.0 - 0.55 * smoothstep(0.45, 1.0, ph));
        vPx = min(uPx * length(modelMatrix[0].xyz) * size / -mv.z, 72.0);
        gl_PointSize = vPx;
        vKind = aSeed.y;
        vA = step(0.0, tau) * step(ph, 1.0) * step(tp.y, uSea) * step(0.5, uMove);
        if (vA < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);                    // 出番でない粒は画面の外へ
      }`,
    fragmentShader: `
      uniform float uGrain;
      varying float vA, vPx, vKind;
      varying vec3 vDir;
      ${PAL_GLSL}
      void main() {
        // しずくの形: 進む向きの先が丸く、後ろへ尾を引く（速いほど長い）。小さい粒は墨の点、大きい粒は白か水色に墨の輪郭
        vec2 c = gl_PointCoord * 2.0 - 1.0;
        float a = dot(c, vDir.xy), b = dot(c, vec2(-vDir.y, vDir.x));
        float R = mix(0.62, 0.40, vDir.z), ac = 0.92 - R, tail = mix(ac - R, -0.95, vDir.z);   // 頭の丸の半径と中心、尾の先
        float f = a > ac ? R - length(vec2(a - ac, b)) : R * pow(clamp((a - tail) / (ac - tail), 0.0, 1.0), 0.8) - abs(b);
        float d = f * vPx * 0.5;                                                 // 輪郭までの距離（画面の画素、内側が正）
        if (d < -1.0) discard;
        float big = smoothstep(5.0, 8.0, vPx);
        vec3 fill = mix(lin(NAVY), mix(lin(CREAM), lin(PALE), step(0.72, vKind)), big);
        vec3 col = mix(lin(LINE), fill, smoothstep(1.6, 2.6, d) * big + (1.0 - big));
        col *= 1.0 + uGrain * (0.07 * grain(floor(gl_FragCoord.xy / 2.0)) - 0.05);
        gl_FragColor = vec4(col, vA * smoothstep(-1.0, 0.5, d));
        #include <colorspace_fragment>
      }`,
  }));
  burst.frustumCulled = true; burst.renderOrder = 5;
  g.add(burst);

  let enabled = true;
  g.userData = {
    ribbons, burst,
    // 版画の見え方のときだけ出す
    setOn(on) { enabled = on; g.visible = on; },
    // 粒の見かけの大きさを画面に合わせる（描く高さの画素数と画角から）。seaY = 海面の高さ（大波の足元からの高さ）
    setView(heightPx, fovDeg, seaY) { BU.uPx.value = heightPx / (2 * Math.tan(fovDeg * Math.PI / 360)); if (seaY != null) BU.uSea.value = BASEY - seaY * PPU; },
    // 帯に横切らせたくない場所があるページでは、ここに { camera, rects() } を入れる。rects() は、空けておく長方形
    // [左, 下, 右, 上]（画面の端を -1〜1 とする座標）の配列を返す。帯が出ているあいだだけ呼ぶ
    clear: null,
    update(time, reduce) {
      const on = enabled && !reduce && uniforms.uMove.value > 0.5;
      g.visible = on;
      if (!on) return;
      const s0 = wave.userData.beat.s, clear = g.userData.clear;
      BU.uBeatS.value = s0;
      let rects = null;
      for (const r of ribbons) {
        const { def, mesh, U } = r;
        let s = s0 + def.lead; if (s >= BEAT.P) s -= BEAT.P;
        s = Math.floor(s * STEP + 1e-4) / STEP;                                    // コマ送り
        mesh.visible = s > 0 && s < def.gone;
        if (!mesh.visible) { r.from = 0; continue; }
        if (clear && r.from < 1) {
          if (!rects) { rects = clear.rects(); clear.camera.updateMatrixWorld(); g.updateWorldMatrix(true, false); }
          if (rects.length) r.from = Math.max(r.from, clearFrom(r, clear.camera, rects));   // 一振りのあいだは、根元を先へ送るだけ（戻さない）
        }
        if (r.from >= 1) { mesh.visible = false; continue; }                       // この一振りでは引っ込める
        const x = Math.min(s / def.sweep, 1), k = Math.min(Math.max((s - def.fade) / (def.gone - def.fade), 0), 1), f = r.from;
        U.uHead.value = f + (1 - f) * (1 - (1 - x) ** 2.4);
        U.uTail.value = f + (1 - f) * 0.8 * k ** 1.5;
        U.uThin.value = 1 - k ** 2.2;
      }
    },
  };
  return g;
}
