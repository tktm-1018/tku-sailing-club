# ヨット部サイト 作り直し版

uberdesigner の「Deep End」を土台にした新しいデザイン。いま公開中のサイト（リポジトリ直下の HTML）とは別に置いている。

- 文章・予定・写真の差し替え: `src/content.ts`
- 文章を変えたら `npm run assets`（使う文字だけのフォントと、青に寄せた写真を作り直す。Python の Pillow / fonttools / brotli が必要）
- 確認: `npm install` → `npm run dev`
- 書き出し: `npm run build` → `dist/`
- 部員日記は、公開中のサイトと同じ Google スプレッドシートを読む
