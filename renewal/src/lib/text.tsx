// "経験*ゼロ*|からでも、" を文節ごとに分ける。文節の途中では改行しない。
export function Phrases({ text }: { text: string }) {
  return text.split('|').map((phrase, i) => (
    <span className="phrase" key={i}>
      {phrase.split(/(\*[^*]+\*)/g).filter(Boolean).map((p, j) =>
        p.startsWith('*') ? <span className="w is-accent" key={j}>{p.slice(1, -1)}</span> : <span className="w" key={j}>{p}</span>
      )}
    </span>
  ));
}

export function Chars({ text }: { text: string }) {
  return [...text].map((ch, i) => (
    <span className="ch" key={i} aria-hidden="true"><span className="ch__in">{ch === ' ' ? '\u00a0' : ch}</span></span>
  ));
}
