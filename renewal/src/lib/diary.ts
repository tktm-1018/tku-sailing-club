// 部員日記: 公開しているGoogleスプレッドシートをCSVで読む（いまのサイトと同じ仕組み）。
const SHEET_ID = '1umjJRX_QhRxvbCQWSArZpS1KvB5E8g8VO8MS6y7EKgg';

export interface Entry { id: string; author: string; title: string; body: string; photos: string[]; date: Date | null; rawDate: string; key: string }

export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Googleドライブの共有URLを、画像として直接表示できるURLに直す。http(s) 以外は捨てる。
function photoUrl(url: string): string | null {
  const m = url.match(/[?&]id=([\w-]+)/) ?? url.match(/\/d\/([\w-]+)/);
  if (m) return `https://lh3.googleusercontent.com/d/${m[1]}=w1200`;
  return /^https?:\/\//.test(url) ? url : null;
}

export async function fetchEntries(): Promise<Entry[]> {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&gid=0&_=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // 列: タイムスタンプ, 名前(非掲載), タイトル, 本文, 学年, イニシャル, 写真URL
  return parseCSV(await res.text()).slice(1)
    .filter((r) => r.length >= 4 && (r[2] || r[3]))
    .map((r) => {
      const rawDate = (r[0] || '').split(' ')[0];
      const [y, m, d] = rawDate.split(/[/-]/).map(Number);
      const year = (r[4] || '').trim();
      return {
        author: ((r[5] || '').trim() || '匿名') + (year ? ` / ${year}` : ''),
        title: r[2] || '（無題）', body: r[3] || '',
        photos: (r[6] || '').split(/,\s*/).map((s) => s.trim()).filter(Boolean).map(photoUrl).filter((u): u is string => !!u),
        date: y && m && d ? new Date(y, m - 1, d) : null, rawDate, key: r[0] || '', id: '',
      };
    })
    .sort((a, b) => stamp(b.key) - stamp(a.key))
    .map((e, i) => ({ ...e, id: `entry-${i}` }));
}

// "2026/04/27 9:05:16" は時が1桁になることがあるので、文字ではなく数で比べる。
function stamp(s: string): number {
  const [y = 0, mo = 1, d = 1, h = 0, mi = 0, se = 0] = (s.match(/\d+/g) ?? []).map(Number);
  return new Date(y, mo - 1, d, h, mi, se).getTime();
}
