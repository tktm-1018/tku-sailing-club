// サイトの文章・写真・予定は、すべてこのファイルで変えられます。
// 文章を変えたあとは `npm run assets` で文字を作り直してください。

export interface MediaItem { src: string; alt: string; /** 切り抜きの中心（object-position） */ pos?: string }
export interface Link { label: string; href: string }
export interface ScheduleRow {
  date: string; name: string; note: string;
  kind: 'race' | 'camp' | 'meet';
  /** 4月を0とした開始位置と長さ（か月）。帯の表示に使う */
  from: number; span: number;
}

const img = (n: number | string, alt: string, pos?: string): MediaItem => ({ src: `img/${n}.webp`, alt, pos });

export const site = {
  name: '東京経済大学 体育会ヨット部',
  wordmark: ['TKU', 'Yacht'],
  cta: { label: '体験乗船に申し込む', href: '#contact' },
  nav: [
    { label: '部の紹介', href: '#about' },
    { label: 'ヨットの魅力', href: '#yacht' },
    { label: '年間予定', href: '#schedule' },
    { label: '部員の声', href: '#voices' },
    { label: 'Q&A・アクセス', href: '#faq' },
    { label: '部員日記', href: 'diary.html' },
  ] as Link[],
  instagram: 'https://www.instagram.com/tku_yacht470?igsh=aGx3c2RpZjllcHpt',
  x: 'https://x.com/Sailing_Toukei?s=20',
  form: 'https://forms.gle/Ece2erhBdSKrENtf8',
};

export const hero = {
  lines: ['Sail into', 'the future'],
  scribble: '初心者、大歓迎！',
  media: img(2344, '波しぶきを上げて走る470級ヨットと、身を乗り出す2人の部員', '24% 50%'),
  next: { label: '新入部員 募集中', when: '体験乗船 随時受付' },
  price: { value: '0円', label: '体験乗船' },
};

// *星* で囲んだ語は青になる。| は改行してよい位置。
export const manifesto = {
  text: '経験*ゼロ*|からでも、|4年間で|*全国大会*を|目指せる。|海の上で|*風*を|読み、|*仲間*と|協力しながら|艇を|操る。|部員の|ほとんどが、|*大学から*|ヨットを|始めました。',
  pileTitle: ['Wind.', 'Waves.', 'Crew.'],
  photos: [
    img(4827, '艇の上で帆を操る2人の部員', '50% 50%'),
    img(4840, '艇の外へ身を乗り出してバランスを取る部員', '68% 60%'),
    img(2342, '風を受けて走る艇', '18% 50%'),
    img(4837, 'ハーバーの前を進む艇', '66% 50%'),
    img(4800, 'ゴムボートから海を見る部員', '64% 50%'),
    img(2357, '夕日に光る海と江の島', '92% 50%'),
  ],
};

export const mosaic: { lines: (string | MediaItem)[][]; features: { title: string; text: string }[] } = {
  lines: [
    ['From', img(4836, '走る艇', '40% 70%'), 'zero'],
    ['Two', img(4841, '並んで走る2艇', '60% 80%'), 'a boat'],
    ['Four', img(2336, '波を越える艇', '20% 60%'), 'years'],
    [img(4845, '仲間の艇を見守る部員', '60% 80%'), 'one crew'],
  ],
  features: [
    { title: '大学から始める人がほとんど', text: 'ヨット部に入る学生の大半が未経験者。高校までの経歴は関係ありません。スタートラインはみんな同じだから、努力次第で誰でも活躍できます。' },
    { title: '一生モノの仲間ができる', text: '2人1組でレースに挑むヨット競技は、信頼関係が不可欠。苦楽を共にした仲間との絆は、卒業後もずっと続く宝物です。' },
    { title: '自然の中で心もリフレッシュ', text: '海の上で風を感じ、波を読む。普段の大学生活では味わえない非日常の体験が待っています。最高のストレス解消にもなります。' },
  ],
};

export const schedule: { title: string; scribble: string; tabs: { id: string; label: string; kind?: ScheduleRow['kind'] }[]; rows: ScheduleRow[] } = {
  title: 'Schedule',
  scribble: '一年の流れ',
  tabs: [
    { id: 'all', label: 'すべて' },
    { id: 'race', label: 'レース', kind: 'race' },
    { id: 'camp', label: '合宿', kind: 'camp' },
    { id: 'meet', label: '交流', kind: 'meet' },
  ],
  rows: [
    { date: '4月', name: '新歓', note: '体験乗船会・新入生歓迎イベント', kind: 'meet', from: 0, span: 1 },
    { date: '5月 GW', name: '春インカレ', note: '春季ヨット選手権', kind: 'race', from: 1, span: 0.4 },
    { date: '7月下旬〜9月初旬', name: '夏合宿', note: '3〜4日サイクルの集中練習', kind: 'camp', from: 3.7, span: 1.6 },
    { date: '8月', name: 'OB総会', note: 'OB・OGとの交流', kind: 'meet', from: 4, span: 1 },
    { date: '9月下旬〜10月初旬', name: '秋インカレ', note: '秋季ヨット選手権', kind: 'race', from: 5.7, span: 0.6 },
    { date: '12月', name: '納会', note: '1年の振り返り', kind: 'meet', from: 8, span: 1 },
    { date: '2月中旬〜3月', name: '春合宿', note: '3〜4日サイクルの集中練習', kind: 'camp', from: 10.5, span: 1.5 },
    { date: '3月', name: '追い出しコンパ', note: '4年生の卒業を祝う', kind: 'meet', from: 11, span: 1 },
  ],
};

export const voices = {
  title: 'The Crew',
  scribble: '部員の声',
  intro: '学部も学年もばらばら。始めたきっかけもそれぞれの3人に聞きました。',
  note: '写真は活動風景です',
  people: [
    { name: 'A.T さん', info: '経済学部 3年 / スキッパー', quote: '運動部に入るか迷っていましたが、体験乗船で「これだ！」と感じました。未経験でも1年でレースに出られるようになります。授業との両立もできていて、充実した大学生活を送れています。', media: img(4835, '舵を取る部員と艇', '38% 50%') },
    { name: 'M.S さん', info: '経営学部 2年 / クルー', quote: '「ヨット？お金かかりそう…」と最初は思いましたが、全然そんなことなかったです。先輩が優しく教えてくれて、すぐに馴染めました。海の上は本当に気持ちいいです！', media: img(4844, '艇の外へ身を乗り出すクルー', '58% 50%') },
    { name: 'K.Y さん', info: 'コミュニケーション学部 4年 / 主将', quote: 'ヨット部で培ったリーダーシップやチームワークは、就活でもかなり活きました。他のどの部活でも得られなかった経験ができたと自信を持って言えます。', media: img(4828, '2人で乗り込む艇', '58% 50%') },
  ],
};

export const club: {
  headline: string[]; aside: { media: MediaItem; text: string };
  lists: { label: string; items: string[]; note: string; link?: Link }[];
  faq: { q: string; a: string }[];
} = {
  headline: ['はじめての海へ、', '手ぶらでどうぞ。'],
  aside: { media: img(4837, 'ハーバーの前を進む東経大の艇', '60% 60%'), text: 'ヨットや備品は部のものを使います。個人で高額な道具を買う必要はありません。' },
  lists: [
    { label: '練習場所', items: ['江の島', 'ヨットハーバー'], note: '神奈川県藤沢市江の島', link: { label: '地図を開く', href: 'https://www.google.com/maps/search/?api=1&query=%E6%B1%9F%E3%81%AE%E5%B3%B6%E3%83%A8%E3%83%83%E3%83%88%E3%83%8F%E3%83%BC%E3%83%90%E3%83%BC' } },
    { label: '活動日', items: ['土曜・日曜'], note: '平日は大学でミーティングなど。テスト期間は休めます。' },
    { label: 'はじめる費用', items: ['体験乗船 0円', '1年目の部費 0円'], note: '合宿費と交通費は自費です。' },
  ],
  faq: [
    { q: 'ヨット未経験でも大丈夫ですか？', a: 'もちろんです！部員のほぼ全員が大学からヨットを始めています。基礎から丁寧に教えるので、運動経験がなくても心配いりません。' },
    { q: '費用はどのくらいかかりますか？', a: '月々の部費と合宿費、交通費は自費負担となりますが、入部初年度は部費は徴収しておりません。ヨットや備品は部のものを使用するため、個人で高額な道具を購入する必要はありません。詳しくはお問い合わせください。' },
    { q: '学業との両立はできますか？', a: '活動は主に週末が中心のため、平日の授業にはしっかり出られます。テスト期間には部活を休むことも可能で、文武両道を実現している部員が多いです。' },
    { q: '泳げなくても入れますか？', a: 'ライフジャケットを必ず着用するので、泳ぎに自信がなくても問題ありません。安全管理は徹底していますのでご安心ください。' },
    { q: '練習場所はどこですか？', a: '主な練習場所は神奈川県藤沢市の江の島ヨットハーバーです。美しい海で練習ができます。' },
    { q: '体験乗船はできますか？', a: 'はい！新歓期間中はもちろん、それ以外の時期でも体験乗船を随時受け付けています。まずは一度、海に出てみてください！' },
  ],
};

export const log = {
  title: 'Photo log',
  scribble: 'ギャラリー',
  photos: [4792, 4795, 4797, 4798, 4800, 4805, 4806, 4811, 4812, 4814, 4817, 4818, 4825, 4827, 4828, 4829, 4834, 4835, 4836, 4837, 4840, 4841, 4844],
  last: '次は、あなた。',
};

export const contact = {
  quote: ['風と共に、', '仲間と共に。'],
  lead: '体験乗船は無料。手ぶらで参加OK。申し込みはSNSのDMでどうぞ。',
  handle: '@tku_yacht470',
  blocks: [
    { label: '練習場所', lines: ['江の島ヨットハーバー', '神奈川県藤沢市江の島'] },
    { label: '大学', lines: ['東京経済大学', '〒185-8502', '東京都国分寺市南町1-7-34'] },
  ],
  related: [
    { label: '東京経済大学 公式サイト', href: 'https://www.tku.ac.jp/' },
    { label: '関東学生ヨット連盟', href: 'https://kantogakuren.org/' },
    { label: '全日本学生ヨット連盟', href: 'https://www.zennihon201809.com/' },
  ] as Link[],
  marquee: 'Sail into the future · TKU Yacht Club · ',
  legal: '© 2026 東京経済大学 体育会ヨット部',
};
