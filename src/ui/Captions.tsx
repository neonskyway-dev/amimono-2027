import { useEffect, useState } from 'react';
import { CAPTIONS } from '../copy';
import type { Director } from '../director';
import { CUE } from '../knit/timeline';

/** 布に縫いつける、織りネームのような字幕 */
export function Captions({ director, name }: { director: Director; name: string }) {
  const [now, setNow] = useState(-1);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => director.subscribe((t) => { setNow(CAPTIONS.findIndex((c) => t >= c.from && t < c.to)); setRevealed(t >= CUE.reveal); }), [director]);
  const c = CAPTIONS[now];
  return (
    <div className="captions">
      {c && <div className={`tag at-${c.at}${c.big ? ' is-big' : ''}`} key={now}>{c.lines.map((l, i) => <span key={l} style={{ animationDelay: `${0.12 + i * 0.22}s` }}>{l}</span>)}</div>}
      <p className="sr" role="status">{revealed ? name : ''}</p>
    </div>
  );
}
