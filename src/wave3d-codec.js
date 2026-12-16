// 大波の形のデータ（models/wave3d.model.js）を元に戻す。作る側は tools/wave3d/pack.mjs で、手順はこのファイルの codeWave を
// そのまま使う（書くときも読むときも同じ1本の手順を通るので、食い違いが起きない）。
//
// 小さくする考え方（形は1ビットも変えない）:
// ・泡の殻と水の壁は同じ三角形分割を共有しているので、頂点と三角形は1回だけ持ち、三角形ごとに「泡・壁・両方」の印を付ける。
// ・三角形は、隣の三角形から辺をまたいで1枚ずつ広げていく順に並べる。新しい三角形の3つ目の頂点は
//   「新しい頂点」「いま広げている縁の左隣」「右隣」のどれかでほぼ言い切れるので、頂点番号を書かずに済む。
// ・新しい頂点の位置は、またいだ辺の向かい側にできる平行四辺形の頂点から予測して、その差だけを書く。
// ・奥行きなどの値は、またいだ三角形を通る平面をその頂点の位置まで延ばした値から予測して、差だけを書く（整数だけで計算）。
// ・差は「何ビットの大きさか」を周りの大きさに合わせて学習しながら、算術符号（レンジコーダ）で詰める。
// 計算は整数と、整数どうしの割り算の切り捨てだけなので、どのブラウザでも同じ結果になる。最後に全体の検算（sum）をする。

const NCTX = 16, TOP = NCTX * 32, SEC = TOP + 32, INT_SIZE = SEC + 64;
const LAYOUT = (() => {
  let n = 0; const mk = (k) => { const o = n; n += k; return o; };
  return {
    SYM: mk(25 * 8), FLAG: mk(4 * 4), SEED: mk(2), REF: mk(INT_SIZE), X: mk(INT_SIZE), Y: mk(INT_SIZE),
    ZO: mk(INT_SIZE), TF: mk(INT_SIZE), UD: mk(INT_SIZE), ZF: mk(INT_SIZE), TW: mk(INT_SIZE), S: mk(INT_SIZE),
    MAP0: mk(INT_SIZE), MAP1: mk(INT_SIZE), SIZE: n,
  };
})();
const FAR = 64;
export { LAYOUT, NCTX, TOP, SEC };

// 算術符号の読み手。0/1 の確率は、速く追う値と遅く追う値の2つの平均で持つ
export class RangeDecoder {
  constructor(u8) {
    this.b = u8; this.p = 5; this.range = 0xFFFFFFFF; this.n = 0;
    this.code = ((u8[1] << 24) | (u8[2] << 16) | (u8[3] << 8) | u8[4]) >>> 0;
    this.f = new Uint16Array(LAYOUT.SIZE).fill(32768); this.s = new Uint16Array(LAYOUT.SIZE).fill(32768);
  }
  fill() { while (this.range < 16777216) { this.range = (this.range << 8) >>> 0; this.code = ((this.code << 8) | this.b[this.p++]) >>> 0; } }
  bit(i) {
    const f = this.f[i], s = this.s[i];
    let p = (f + s) >>> 5; if (p < 1) p = 1;
    const bound = (this.range >>> 12) * p;
    let r = 0;
    if (this.code < bound) { this.range = bound; this.f[i] = f + ((65536 - f) >> 4); this.s[i] = s + ((65536 - s) >> 7); }
    else { this.code -= bound; this.range -= bound; this.f[i] = f - (f >> 4); this.s[i] = s - (s >> 7); r = 1; }
    this.fill();
    return r;
  }
  raw(n) {
    let v = 0;
    while (n-- > 0) {
      this.range >>>= 1; v <<= 1;
      if (this.code >= this.range) { this.code -= this.range; v |= 1; }
      this.fill();
    }
    return v;
  }
  tree(base, nbits) { let m = 1; for (let i = 0; i < nbits; i++) m = (m << 1) | this.bit(base + m); return m - (1 << nbits); }
  // 0以上の整数。まず大きさのビット数 n（周りの大きさ ctx ごとに学習）、次に上位2ビット（学習あり）、残りはそのまま
  uint(base, ctx) {
    const n = this.tree(base + ctx * 32, 5); this.n = n;
    if (n < 2) return n;
    const t = this.bit(base + TOP + n);
    let u = 2 | t;
    if (n > 2) { u = (u << 1) | this.bit(base + SEC + n * 2 + t); if (n > 3) u = u * (1 << (n - 3)) + this.raw(n - 3); }
    return u;
  }
  // 符号付きの整数（0, -1, 1, -2, 2, … の順に 0, 1, 2, 3, 4, … と数えたもの）
  int(base, ctx) { const u = this.uint(base, ctx); return u & 1 ? -(u + 1) / 2 : u / 2; }
}

const bitsFor = (n) => 32 - Math.clz32(n - 1);       // 0..n-1 を表すのに要るビット数
const bad = () => { throw new Error('wave model: damaged data'); };       // 壊れたファイルで止まらなくなるのを防ぐ（正しいファイルでは起きない）

// 書くときも読むときも通る1本の手順。io は読み手（RangeDecoder）か書き手、src は書くときだけ渡す元データ
export function codeWave(io, h, src) {
  const N = h.nv, M = h.nt, L = LAYOUT;
  const xy = new Uint16Array(2 * N), tri = new Uint16Array(3 * M), flag = new Uint8Array(M);
  const pa = new Int32Array(N), pb = new Int32Array(N), pc = new Int32Array(N);       // 各頂点を予測する元になった三角形
  // 縁（まだ先を調べていない辺 a→b、向かいの頂点 c、その三角形の印 f）。積んだ順の逆に取り出す。
  // 頂点ごとに「そこから出る縁」「そこへ入る縁」をたどれるようにしてある
  const G = 3 * M + 3, ga = new Uint16Array(G), gb = new Uint16Array(G), gc = new Uint16Array(G), gf = new Uint8Array(G), shut = new Uint8Array(G);
  const fo = new Int32Array(N).fill(-1), fi = new Int32Array(N).fill(-1), no = new Int32Array(G), ni = new Int32Array(G);
  let nv = 0, nt = 0, top = 0, s1 = 0, s2 = 0, nx = 0, ny = 0;
  const unlink = (g) => {
    const u = ga[g], v = gb[g];
    if (fo[u] === g) fo[u] = no[g]; else { let p = fo[u]; while (no[p] !== g) p = no[p]; no[p] = no[g]; }
    if (fi[v] === g) fi[v] = ni[g]; else { let p = fi[v]; while (ni[p] !== g) p = ni[p]; ni[p] = ni[g]; }
  };
  // 三角形の辺 u→v（向かいの頂点 w）。逆向きの辺がすでに縁にあればそこが閉じ、なければ新しい縁になる
  const edge = (u, v, w, f) => {
    for (let g = fo[v]; g >= 0; g = no[g]) if (gb[g] === u) { shut[g] = 1; unlink(g); return; }
    shut[top] = 0; ga[top] = u; gb[top] = v; gc[top] = w; gf[top] = f;
    no[top] = fo[u]; fo[u] = top; ni[top] = fi[v]; fi[v] = top; top++;
  };
  const point = (v, px, py) => {
    const x = px + io.int(L.X, Math.min(NCTX - 1, Math.max(nx, ny)), src ? src.x(v) - px : 0); nx = io.n;
    const y = py + io.int(L.Y, Math.min(NCTX - 1, nx), src ? src.y(v) - py : 0); ny = io.n;
    xy[2 * v] = x; xy[2 * v + 1] = y;
  };

  // ---- 1. つながり・印・頂点の位置
  while (nt < M) {
    if (!top) {                                    // 縁が尽きた: 離れた島の最初の三角形
      if (src) src.seed();
      const t = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        let v;
        if (io.bit(L.SEED, src ? src.seedOld(k) : 0)) { v = io.raw(bitsFor(nv), src ? src.seedId(k) : 0); if (v >= nv) bad(); }
        else {
          v = nv++; if (v >= N) bad(); if (src) src.bind(v, k);
          pa[v] = v - 1; pb[v] = pc[v] = -1;
          point(v, v ? xy[2 * v - 2] : 0, v ? xy[2 * v - 1] : 0);
        }
        t[k] = v;
      }
      const f = io.tree(L.FLAG, 2, src ? src.flag() : 0);
      tri[3 * nt] = t[0]; tri[3 * nt + 1] = t[1]; tri[3 * nt + 2] = t[2]; flag[nt++] = f;
      edge(t[0], t[1], t[2], f); edge(t[1], t[2], t[0], f); edge(t[2], t[0], t[1], f);
      continue;
    }
    const g = --top;
    if (shut[g]) continue;
    unlink(g);
    const a = ga[g], b = gb[g], c = gc[g];
    const la = fi[a] >= 0 ? ga[fi[a]] : -1, rb = fo[b] >= 0 ? gb[fo[b]] : -1;       // 縁に沿った左隣・右隣の頂点
    // 0: この辺の先に三角形は無い  1: 新しい頂点  2: 縁の左隣  3: 縁の右隣  4: それ以外の既にある頂点
    const sym = io.tree(L.SYM + (s1 * 5 + s2) * 8, 3, src ? src.gate(a, b, la, rb) : 0);
    s2 = s1; s1 = sym;
    if (!sym) continue;
    let v;
    if (sym === 1) {
      v = nv++; if (v >= N) bad(); if (src) src.bind(v);
      pa[v] = a; pb[v] = b; pc[v] = c;
      point(v, xy[2 * a] + xy[2 * b] - xy[2 * c], xy[2 * a + 1] + xy[2 * b + 1] - xy[2 * c + 1]);
    } else if (sym === 2) v = la;
    else if (sym === 3) v = rb;
    else v = nv - 1 - io.uint(L.REF, 0, src ? nv - 1 - src.pendId() : 0);
    if (v < 0 || v >= nv || sym > 4) bad();
    const f = io.tree(L.FLAG + gf[g] * 4, 2, src ? src.flag() : 0);
    tri[3 * nt] = b; tri[3 * nt + 1] = a; tri[3 * nt + 2] = v; flag[nt++] = f;
    edge(a, v, b, f); edge(v, b, a, f);
  }

  // ---- 2. 頂点ごとの値（泡: 表の奥行き・厚み・縁からの距離、壁: 表の奥行き・厚み・峰からの距離）
  const useF = new Uint8Array(N), useW = new Uint8Array(N);
  for (let t = 0; t < M; t++) {
    const f = flag[t];
    for (let k = 0; k < 3; k++) { const v = tri[3 * t + k]; if (f & 1) useF[v] = 1; if (f & 2) useW[v] = 1; }
  }
  const zo = new Int32Array(N), tF = new Int32Array(N), ud = new Int32Array(N), zf = new Int32Array(N), tW = new Int32Array(N), s = new Int32Array(N);
  const NONE = 1 << 30;
  const predict = (A, use, v) => {
    const a = pa[v], b = pb[v], c = pc[v];
    const ha = a >= 0 && use[a], hb = b >= 0 && use[b], hc = c >= 0 && use[c];
    if (ha && hb && hc) {
      const ax = xy[2 * a], ay = xy[2 * a + 1], bx = xy[2 * b], by = xy[2 * b + 1], cx = xy[2 * c], cy = xy[2 * c + 1], vx = xy[2 * v], vy = xy[2 * v + 1];
      let D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (D) {
        let wa = (bx - vx) * (cy - vy) - (by - vy) * (cx - vx), wb = (cx - vx) * (ay - vy) - (cy - vy) * (ax - vx);
        if (D < 0) { D = -D; wa = -wa; wb = -wb; }
        const wc = D - wa - wb;
        // 四捨五入（整数だけで正確に決まる）。元の三角形がつぶれかけで、極端に遠くまで延ばすことになる場合は使わない
        if (Math.abs(wa) + Math.abs(wb) + Math.abs(wc) <= FAR * D) return Math.floor((2 * (wa * A[a] + wb * A[b] + wc * A[c]) + D) / (2 * D));
      }
      return A[a] + A[b] - A[c];
    }
    if (ha && hb) return (A[a] + A[b]) >> 1;
    return ha ? A[a] : hb ? A[b] : hc ? A[c] : NONE;
  };
  const stream = (A, use, base, get) => {
    let last = 0, n1 = 0, n2 = 0;
    return (v) => {
      let p = predict(A, use, v); if (p === NONE) p = last;
      last = A[v] = p + io.int(base, Math.min(NCTX - 1, (n1 + n2 + 1) >> 1), src ? get(v) - p : 0); n2 = n1; n1 = io.n;
    };
  };
  const cZo = stream(zo, useF, L.ZO, src && src.zo), cTf = stream(tF, useF, L.TF, src && src.tF), cUd = stream(ud, useF, L.UD, src && src.ud);
  const cZf = stream(zf, useW, L.ZF, src && src.zf), cTw = stream(tW, useW, L.TW, src && src.tW), cS = stream(s, useW, L.S, src && src.s);
  for (let v = 0; v < N; v++) {
    if (useF[v]) { cZo(v); cTf(v); cUd(v); }
    if (useW[v]) { cZf(v); cTw(v); cS(v); }
  }

  // ---- 3. 背中の模様用の小さな地図（2枚）。左・上・左上から予測
  const mw = h.mw, mh = h.mh, map = new Uint8Array(mw * mh * 2), up = new Uint8Array(mw);
  for (let ch = 0; ch < 2; ch++) {
    const base = ch ? L.MAP1 : L.MAP0;
    up.fill(0);
    for (let y = 0; y < mh; y++) {
      let nl = 0;
      for (let x = 0; x < mw; x++) {
        const i = (y * mw + x) * 2 + ch;
        let p;
        if (!y) p = x ? map[i - 2] : 0;
        else if (!x) p = map[i - 2 * mw];
        else {
          const A = map[i - 2], B = map[i - 2 * mw], C = map[i - 2 * mw - 2];
          p = C >= Math.max(A, B) ? Math.min(A, B) : C <= Math.min(A, B) ? Math.max(A, B) : A + B - C;
        }
        const d = io.int(base, Math.min(NCTX - 1, nl + up[x]), src ? ((src.map[i] - p + 128) & 255) - 128 : 0);
        nl = up[x] = io.n;
        map[i] = (p + d) & 255;
      }
    }
  }
  const zu = new Int16Array(N), zb = new Int16Array(N);
  for (let v = 0; v < N; v++) { zu[v] = zo[v] - tF[v]; zb[v] = zf[v] - tW[v]; }
  return { xy, tri, flag, zo: Int16Array.from(zo), zu, zf: Int16Array.from(zf), zb, s: Uint16Array.from(s), ud: Uint8Array.from(ud), map };
}

// 検算（全部の配列のバイトを通した FNV-1a）
export function checksum(d) {
  let x = 0x811c9dc5;
  for (const k of ['xy', 'tri', 'flag', 'zo', 'zu', 'zf', 'zb', 's', 'ud', 'map']) {
    const a = d[k], u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < u.length; i++) x = Math.imul(x ^ u[i], 0x01000193);
  }
  return x >>> 0;
}

// 読み込んだデータを、描画に使う形にする: 頂点は泡と壁で共通、三角形の番号は泡用・壁用の2本、足元をふさぐ板
export function unpackWave(u8, meta) {
  const P = meta.pack;
  if (!P || P.v !== 1) throw new Error('wave model: unknown format');
  const d = codeWave(new RangeDecoder(u8), { nv: P.nv, nt: P.nt, mw: meta.back.w, mh: meta.back.h }, null);
  if (checksum(d) !== P.sum) throw new Error('wave model: checksum mismatch');
  const { tri, flag, xy } = d, M = P.nt, N = P.nv;
  let nF = 0, nW = 0;
  for (let t = 0; t < M; t++) { if (flag[t] & 1) nF++; if (flag[t] & 2) nW++; }
  const idxF = new Uint16Array(3 * nF), idxW = new Uint16Array(3 * nW);
  for (let t = 0, i = 0, j = 0; t < M; t++) {
    if (flag[t] & 1) { idxF[i++] = tri[3 * t]; idxF[i++] = tri[3 * t + 1]; idxF[i++] = tri[3 * t + 2]; }
    if (flag[t] & 2) { idxW[j++] = tri[3 * t]; idxW[j++] = tri[3 * t + 1]; idxW[j++] = tri[3 * t + 2]; }
  }
  // 足元（原画の下端の線）に乗っている辺ごとに、表の面と裏の面のあいだをふさぐ四角形
  const yb = meta.baseY * meta.xyScale, pos = [], idx = [];
  const caps = (ix, za, zb) => {
    const seen = new Set();
    for (let i = 0; i < ix.length; i += 3) for (let k = 0; k < 3; k++) {
      const p = ix[i + k], q = ix[i + (k + 1) % 3];
      if (xy[2 * p + 1] !== yb || xy[2 * q + 1] !== yb) continue;
      const a = Math.min(p, q), b = Math.max(p, q), key = a * N + b;
      if (seen.has(key)) continue;
      seen.add(key);
      const o = pos.length / 3, xa = xy[2 * a] / meta.xyScale, xb = xy[2 * b] / meta.xyScale;
      pos.push(xa, meta.baseY, za[a] / meta.zs, xb, meta.baseY, za[b] / meta.zs, xb, meta.baseY, zb[b] / meta.zs, xa, meta.baseY, zb[a] / meta.zs);
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
  };
  caps(idxF, d.zo, d.zu); caps(idxW, d.zf, d.zb);
  return { ...d, idxF, idxW, capPos: new Float32Array(pos), capIdx: new Uint16Array(idx) };
}
