// The model that mesh_post.py wrote as one shared mesh (wave3d.shared.bin/json) -> the small file the site loads
// (wave3d.model.js). Nothing is rounded or dropped: the file unpacks to exactly the same numbers.
// The format itself lives in src/wave3d-codec.js (codeWave); this script only supplies the writing half of the
// arithmetic coder and the original data, and then proves the result:
//   1. the packed bytes are unpacked again with the code the site uses, and every array is compared;
//   2. the unpacked model is compared, triangle by triangle with all vertex values, against the two parts of the
//      plain model (wave3d.parts.js) that mesh_post.py wrote and that the pixel checks were made with.
// usage: node pack.mjs [dir with wave3d.shared.* and wave3d.parts.js] [plain model to compare with]
import fs from 'node:fs';
import zlib from 'node:zlib';
import { LAYOUT, NCTX, TOP, SEC, RangeDecoder, codeWave, checksum, unpackWave } from '../../src/wave3d-codec.js';

const OUT = (process.argv[2] || '/home/claude/scratch/wave3d/').replace(/\/?$/, '/');
const REF = process.argv[3] || OUT + 'wave3d.parts.js';
const J = JSON.parse(fs.readFileSync(OUT + 'wave3d.shared.json', 'utf8'));
const bin = fs.readFileSync(OUT + 'wave3d.shared.bin');
const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength);
const sec = (T, k) => new T(ab, J.sections[k][0], J.sections[k][1]);
const N = J.nv, M = J.nt;
const XY = sec(Uint16Array, 'xy'), ZO = sec(Int16Array, 'zo'), ZU = sec(Int16Array, 'zu'), ZF = sec(Int16Array, 'zf'), ZB = sec(Int16Array, 'zb');
const S = sec(Uint16Array, 's'), UD = sec(Uint8Array, 'ud'), T = sec(Uint32Array, 'tri'), FL = sec(Uint8Array, 'flag'), MAP = sec(Uint8Array, 'map');
if (N >= 65536) throw new Error('too many vertices for 16-bit indices');

// ---- the writing half of the arithmetic coder (same probabilities and updates as RangeDecoder)
const blockOf = new Array(LAYOUT.SIZE); {
  const names = Object.keys(LAYOUT).filter((k) => k !== 'SIZE').sort((a, b) => LAYOUT[a] - LAYOUT[b]);
  names.forEach((k, i) => { const end = i + 1 < names.length ? LAYOUT[names[i + 1]] : LAYOUT.SIZE; for (let j = LAYOUT[k]; j < end; j++) blockOf[j] = k; });
}
class RangeEncoder {
  constructor() {
    this.low = 0; this.range = 0xFFFFFFFF; this.cache = 0; this.cacheSize = 1; this.out = []; this.n = 0;
    this.f = new Uint16Array(LAYOUT.SIZE).fill(32768); this.s = new Uint16Array(LAYOUT.SIZE).fill(32768);
    this.cost = {}; this.cur = '';
  }
  shiftLow() {
    if ((this.low >>> 0) < 0xFF000000 || this.low >= 0x100000000) {
      const carry = this.low >= 0x100000000 ? 1 : 0;
      let c = this.cache;
      do { this.out.push((c + carry) & 255); c = 255; } while (--this.cacheSize);
      this.cache = (this.low >>> 24) & 255;
    }
    this.cacheSize++;
    this.low = (this.low & 0xFFFFFF) * 256;
  }
  norm() { while (this.range < 16777216) { this.range = (this.range << 8) >>> 0; this.shiftLow(); } }
  bit(i, v) {
    const f = this.f[i], s = this.s[i];
    let p = (f + s) >>> 5; if (p < 1) p = 1;
    const bound = (this.range >>> 12) * p;
    this.cur = blockOf[i]; this.cost[this.cur] = (this.cost[this.cur] || 0) - Math.log2(v ? 1 - p / 4096 : p / 4096);
    if (!v) { this.range = bound; this.f[i] = f + ((65536 - f) >> 4); this.s[i] = s + ((65536 - s) >> 7); }
    else { this.low += bound; this.range -= bound; this.f[i] = f - (f >> 4); this.s[i] = s - (s >> 7); }
    this.norm();
    return v;
  }
  raw(n, v) {
    this.cost[this.cur] = (this.cost[this.cur] || 0) + n;
    for (let i = n - 1; i >= 0; i--) { this.range >>>= 1; if ((v >>> i) & 1) this.low += this.range; this.norm(); }
    return v;
  }
  tree(base, nbits, v) { let m = 1; for (let i = nbits - 1; i >= 0; i--) { const b = (v >> i) & 1; this.bit(base + m, b); m = (m << 1) | b; } return v; }
  uint(base, ctx, u) {
    if (!(u >= 0 && u < 2 ** 31)) throw new Error('value out of range');
    const n = 32 - Math.clz32(u); this.n = n;
    this.tree(base + ctx * 32, 5, n);
    if (n >= 2) {
      const t = (u >>> (n - 2)) & 1; this.bit(base + TOP + n, t);
      if (n > 2) { this.bit(base + SEC + n * 2 + t, (u >>> (n - 3)) & 1); if (n > 3) this.raw(n - 3, u & ((1 << (n - 3)) - 1)); }
    }
    return u;
  }
  int(base, ctx, v) { this.uint(base, ctx, v >= 0 ? 2 * v : -2 * v - 1); return v; }
  finish() { for (let i = 0; i < 5; i++) this.shiftLow(); return Uint8Array.from(this.out); }
}

// ---- the original mesh, asked by codeWave as it walks: which triangle lies across this edge, and the true values
const dir = new Map();                                 // directed edge u->v  ->  triangles that have it
for (let t = 0; t < M; t++) for (let k = 0; k < 3; k++) {
  const key = T[3 * t + k] * N + T[3 * t + (k + 1) % 3];
  if (dir.has(key)) dir.get(key).push(t); else dir.set(key, [t]);
}
const newId = new Int32Array(N).fill(-1), orig = new Int32Array(N), done = new Uint8Array(M);
const st = { cur: -1, pend: -1, seedV: null, scan: 0, seeds: 0, sym: [0, 0, 0, 0, 0] };
const src = {
  gate(a, b, la, rb) {
    const oa = orig[a], ob = orig[b], list = dir.get(ob * N + oa);
    let t = -1;
    if (list) for (const x of list) if (!done[x]) { t = x; break; }
    if (t < 0) { st.sym[0]++; return 0; }
    done[t] = 1; st.cur = t;
    const p = T[3 * t], q = T[3 * t + 1], r = T[3 * t + 2];
    st.pend = p === ob && q === oa ? r : q === ob && r === oa ? p : q;
    const id = newId[st.pend], sym = id < 0 ? 1 : id === la ? 2 : id === rb ? 3 : 4;
    st.sym[sym]++; return sym;
  },
  bind(v, k) { const ov = k === undefined ? st.pend : st.seedV[k]; newId[ov] = v; orig[v] = ov; },
  pendId() { return newId[st.pend]; },
  seed() { while (done[st.scan]) st.scan++; const t = st.scan; done[t] = 1; st.cur = t; st.seeds++; st.seedV = [T[3 * t], T[3 * t + 1], T[3 * t + 2]]; },
  seedOld(k) { return newId[st.seedV[k]] >= 0 ? 1 : 0; },
  seedId(k) { return newId[st.seedV[k]]; },
  flag() { return FL[st.cur]; },
  x(v) { return XY[2 * orig[v]]; }, y(v) { return XY[2 * orig[v] + 1]; },
  zo(v) { return ZO[orig[v]]; }, tF(v) { return ZO[orig[v]] - ZU[orig[v]]; }, ud(v) { return UD[orig[v]]; },
  zf(v) { return ZF[orig[v]]; }, tW(v) { return ZF[orig[v]] - ZB[orig[v]]; }, s(v) { return S[orig[v]]; },
  map: MAP,
};
const hdr = { nv: N, nt: M, mw: J.meta.back.w, mh: J.meta.back.h };
let t0 = performance.now();
const enc = new RangeEncoder(), written = codeWave(enc, hdr, src), bytes = enc.finish();
const tEnc = performance.now() - t0;

// ---- check 1: unpack with the site's code and compare every number with the original
t0 = performance.now();
const got = codeWave(new RangeDecoder(bytes), hdr, null);
const tDec = performance.now() - t0;
const fail = (m) => { console.error('FAILED: ' + m); process.exit(1); };
for (let v = 0; v < N; v++) {
  const o = orig[v];
  if (got.xy[2 * v] !== XY[2 * o] || got.xy[2 * v + 1] !== XY[2 * o + 1] || got.zo[v] !== ZO[o] || got.zu[v] !== ZU[o] || got.zf[v] !== ZF[o]
    || got.zb[v] !== ZB[o] || got.s[v] !== S[o] || got.ud[v] !== UD[o]) fail('vertex ' + v + ' differs after unpacking');
}
{
  const key = (a, b, c, f) => { const m = Math.min(a, b, c); return (a === m ? [a, b, c] : b === m ? [b, c, a] : [c, a, b]).join(',') + ':' + f; };
  const A = [], B = [];
  for (let t = 0; t < M; t++) {
    A.push(key(T[3 * t], T[3 * t + 1], T[3 * t + 2], FL[t]));
    B.push(key(orig[got.tri[3 * t]], orig[got.tri[3 * t + 1]], orig[got.tri[3 * t + 2]], got.flag[t]));
  }
  A.sort(); B.sort();
  for (let t = 0; t < M; t++) if (A[t] !== B[t]) fail('triangles differ after unpacking');
  for (let i = 0; i < MAP.length; i++) if (got.map[i] !== MAP[i]) fail('map differs after unpacking');
  if (checksum(got) !== checksum(written)) fail('checksum differs');
}
const meta = { ...J.meta, pack: { v: 1, nv: N, nt: M, sum: checksum(got) } };

// ---- check 2: against the plain two-part model. Every triangle of each part, written out with all the values of its
// three corners (orientation kept), must appear exactly once on both sides; the same for the quads that close the foot.
const { default: ref } = await import(REF);
const rbuf = Uint8Array.from(Buffer.from(ref.b64, 'base64')).buffer, RP = ref.meta.parts;
const ra = (Ty, [off, n]) => new Ty(rbuf, off, n);
const full = unpackWave(bytes, meta);
const triKeys = (idx, vkey) => {
  const out = [];
  for (let i = 0; i < idx.length; i += 3) {
    const k = [vkey(idx[i]), vkey(idx[i + 1]), vkey(idx[i + 2])];
    const m = k[0] <= k[1] && k[0] <= k[2] ? 0 : k[1] <= k[2] ? 1 : 2;       // start at the smallest corner, keep the turning direction
    out.push(k[m] + '|' + k[(m + 1) % 3] + '|' + k[(m + 2) % 3]);
  }
  return out.sort();
};
const same = (a, b, what) => { if (a.length !== b.length) fail(what + ': count ' + a.length + ' vs ' + b.length); for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) fail(what + ' differ'); };
{
  const p = RP.foam, xy = ra(Uint16Array, p.xy), zo = ra(Int16Array, p.zo), zu = ra(Int16Array, p.zu), ud = ra(Uint8Array, p.ud);
  same(triKeys(ra(Uint16Array, p.idx), (v) => [xy[2 * v], xy[2 * v + 1], zo[v], zu[v], ud[v]].join(',')),
    triKeys(full.idxF, (v) => [full.xy[2 * v], full.xy[2 * v + 1], full.zo[v], full.zu[v], full.ud[v]].join(',')), 'foam triangles');
  if (new Set(triKeys(full.idxF, (v) => String(v))).size !== p.nt) fail('foam: repeated triangle');
}
{
  const p = RP.wall, xy = ra(Uint16Array, p.xy), zf = ra(Int16Array, p.zf), zb = ra(Int16Array, p.zb), s = ra(Uint16Array, p.s);
  same(triKeys(ra(Uint16Array, p.idx), (v) => [xy[2 * v], xy[2 * v + 1], zf[v], zb[v], s[v]].join(',')),
    triKeys(full.idxW, (v) => [full.xy[2 * v], full.xy[2 * v + 1], full.zf[v], full.zb[v], full.s[v]].join(',')), 'wall triangles');
  if (new Set(triKeys(full.idxW, (v) => String(v))).size !== p.nt) fail('wall: repeated triangle');
}
{
  const quads = (pos, idx) => {
    const out = [];
    for (let i = 0; i < idx.length; i += 6) {
      const c = new Set(idx.slice(i, i + 6)); if (c.size !== 4) fail('cap is not a quad');
      out.push([...c].map((v) => [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]].join(',')).sort().join('|'));
    }
    return out.sort();
  };
  same(quads(ra(Float32Array, RP.caps.pos), ra(Uint16Array, RP.caps.idx)), quads(full.capPos, full.capIdx), 'foot caps');
  const m = ra(Uint8Array, ref.meta.back.map); for (let i = 0; i < m.length; i++) if (m[i] !== full.map[i]) fail('map differs from the plain model');
  for (const k of ['size', 'baseY', 'ppu', 'zs', 'xyScale', 'gmin', 'canon']) if (JSON.stringify(ref.meta[k]) !== JSON.stringify(meta[k])) fail('meta.' + k);
  for (const k of ['w', 'h', 'uMin', 'uRange', 'lip', 'xs']) if (ref.meta.back[k] !== meta.back[k]) fail('meta.back.' + k);
}

const js = 'export default ' + JSON.stringify({ meta, b64: Buffer.from(bytes).toString('base64') }) + ';\n';
fs.writeFileSync(OUT + 'wave3d.model.js', js);
const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('pieces ' + st.seeds + ' | steps: no triangle ' + st.sym[0] + ', new vertex ' + st.sym[1] + ', left ' + st.sym[2] + ', right ' + st.sym[3] + ', other ' + st.sym[4]);
console.log(Object.entries(enc.cost).map(([k, b]) => k + ' ' + kb(b / 8)).join(' | '));
console.log('packed ' + kb(bytes.length) + ' | file ' + kb(js.length) + ', gzip ' + kb(zlib.gzipSync(js, { level: 9 }).length)
  + ' | plain model gzip ' + kb(zlib.gzipSync(fs.readFileSync(REF), { level: 9 }).length)
  + ' | pack ' + tEnc.toFixed(0) + ' ms, unpack ' + tDec.toFixed(0) + ' ms');
console.log('unpacked data is identical to the shared mesh and to both parts of the plain model: verts ' + N + ', tris ' + M
  + ' (foam ' + full.idxF.length / 3 + ', wall ' + full.idxW.length / 3 + '), cap quads ' + full.capIdx.length / 6);
