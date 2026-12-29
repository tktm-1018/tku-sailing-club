import { useEffect, useState } from 'react';
import { initSmooth, onAnchor, reduced } from '../lib/smooth';
import { fetchEntries, type Entry } from '../lib/diary';
import Rail from './Rail';
import Header from './Header';
import Lightbox from './Lightbox';
import { FootGrid, Legal } from './Contact';

const day = (d: Date | null, raw: string) => (d ? `${d.getMonth() + 1}/${d.getDate()}` : raw);

export default function Diary() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [box, setBox] = useState<{ srcs: string[]; at: number } | null>(null);

  useEffect(() => initSmooth(), []);
  useEffect(() => {
    fetchEntries().then(setEntries).catch((e) => { console.error('日記の取得に失敗:', e); setFailed(true); });
  }, []);

  const months: { label: string; items: Entry[] }[] = [];
  entries?.forEach((e) => {
    const label = e.date ? `${e.date.getFullYear()}年${e.date.getMonth() + 1}月` : '日付不明';
    const m = months.find((x) => x.label === label);
    if (m) m.items.push(e); else months.push({ label, items: [e] });
  });

  return (
    <>
      <Rail />
      <Header />
      <main className="page" id="top">
        <section className="dy__head band">
          <h1 className="dy__title"><span aria-hidden="true">Diary</span><span className="scribble scribble--light">部員日記</span></h1>
          <div className="dy__lead">
            <p>部員が綴る練習・大会・合宿の記録。日々の思いと成長の軌跡をお届けします。</p>
            <a className="pill" href="diary-post.html">日記を書く</a>
          </div>
        </section>

        {!entries?.length ? (
          <section className="band dy__state" role="status">
            {failed ? <p>日記を読み込めませんでした。<br />少し時間をおいて、もう一度お試しください。</p>
              : entries ? <p>まだ日記がありません。最初の投稿をしてみよう！</p>
              : <p className={reduced ? '' : 'is-loading'}>日記を読み込んでいます</p>}
          </section>
        ) : (
          <section className="band dy__main">
            <nav className="dy__toc" aria-label="日記の一覧" data-lenis-prevent>
              <p className="dy__count">全 {entries.length} 件</p>
              {months.map((m) => (
                <div key={m.label}>
                  <h2>{m.label}</h2>
                  <ol>{m.items.map((e) => <li key={e.id}><a href={`#${e.id}`} onClick={onAnchor}><span>{day(e.date, e.rawDate)}</span>{e.title}</a></li>)}</ol>
                </div>
              ))}
            </nav>
            <div className="dy__list">
              {entries.map((e) => (
                <article key={e.id} id={e.id}>
                  <p className="dy__meta"><span>{e.date ? `${e.date.getFullYear()}年${e.date.getMonth() + 1}月${e.date.getDate()}日` : e.rawDate}</span><span>{e.author}</span></p>
                  <h2>{e.title}</h2>
                  <p className="dy__body">{e.body}</p>
                  {e.photos.length > 0 && (
                    <div className="dy__photos">
                      {e.photos.map((src, i) => (
                        <button key={src} onClick={() => setBox({ srcs: e.photos, at: i })} aria-label={`写真 ${i + 1} を大きく見る`}>
                          <img src={src} alt="" loading="lazy" onError={(ev) => { ev.currentTarget.parentElement!.hidden = true; }} />
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )}
        <footer className="ct"><div className="ct__main band"><FootGrid /></div><Legal /></footer>
      </main>
      <Lightbox srcs={box?.srcs ?? []} at={box?.at ?? null} onMove={(at) => setBox((b) => b && { ...b, at })} onClose={() => setBox(null)} />
    </>
  );
}
