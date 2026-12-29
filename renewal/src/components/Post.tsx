import { useEffect } from 'react';
import { site } from '../content';
import { initSmooth } from '../lib/smooth';
import Rail from './Rail';
import Header from './Header';
import { FootGrid, Legal } from './Contact';

export default function Post() {
  useEffect(() => initSmooth(), []);
  return (
    <>
      <Rail />
      <Header />
      <main className="page" id="top">
        <section className="dy__head band">
          <h1 className="dy__title"><span aria-hidden="true">Write</span><span className="scribble scribble--light">日記を書く</span></h1>
          <div className="dy__lead"><p>今日の練習・大会・合宿で感じたことを、仲間や後輩に伝えてみよう。</p></div>
        </section>
        <section className="band po">
          <h2>投稿はGoogleフォームから。</h2>
          <p>フォームに必要事項を入力して送信してください。運営側で確認したあと、日記の一覧に載ります。反映まで少し時間がかかる場合があります。</p>
          <div className="ct__btns">
            <a className="pill pill--accent" href={site.form} target="_blank" rel="noopener">Googleフォームで投稿する</a>
            <a className="pill" href="diary.html">日記の一覧へ戻る</a>
          </div>
        </section>
        <footer className="ct"><div className="ct__main band"><FootGrid /></div><Legal /></footer>
      </main>
    </>
  );
}
