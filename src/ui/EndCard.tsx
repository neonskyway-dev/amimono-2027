import { useEffect, useMemo, useState } from 'react';
import { COPY } from '../copy';
import type { Director } from '../director';
import { CUE } from '../knit/timeline';
import { called, type Addressee } from '../lib/name';
import { copy, giftUrl, isMobile, lineHref, shareAnywhere, shareUrl } from '../lib/share';
import { fit } from './fit';

/** typed: 入力されたままの名前。敬称の付け方は、開いた側で同じように決まる */
export type Gift = Addressee & { typed: string };
interface Props { director: Director; filming: boolean; gift: Gift | null; seen: boolean; onAgain: () => void; onGive: () => void }

export function EndCard({ director, filming, gift, seen, onAgain, onGive }: Props) {
  const [stage, setStage] = useState(filming ? 0 : 2);
  useEffect(() => (filming ? director.subscribe((t) => setStage(t >= CUE.end - 0.6 ? 2 : t >= CUE.card - 0.5 ? 1 : 0)) : setStage(2)), [director, filming]);
  const [toast, setToast] = useState('');
  const [manual, setManual] = useState(false);
  const url = useMemo(() => (gift ? giftUrl(shareUrl(), gift.typed) : ''), [gift]);
  const mobile = useMemo(() => isMobile(), []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(''), 3600);
    return () => window.clearTimeout(id);
  }, [toast]);
  if (!stage) return null;

  const onCopy = async () => { const ok = await copy(url); setManual(!ok); setToast(ok ? COPY.end.copied : COPY.end.failed); };
  const onShare = async () => {
    const r = await shareAnywhere(url);
    if (r === 'copied') setToast(COPY.end.copiedAll);
    if (r === 'failed') { setManual(true); setToast(COPY.end.failed); }
  };
  const [head, tail] = gift ? COPY.end.made(called(gift)) : COPY.end.from;

  return (
    <section className={`screen-ui end${stage > 1 ? ' is-on' : ''}${gift ? ' is-gift' : ''}`}>
      <div className="slot" />
      <div className="panel" inert={stage < 2}>
        <h1 className="heading">{gift ? <><span style={fit(head)}>{head}</span><span>{tail}</span></> : <span>{head}</span>}</h1>
        <p className="lead">{gift ? COPY.end.madeNote : tail}</p>
        <div className="actions">
          {gift ? <>
            <a className="btn btn-main" href={lineHref(url, mobile)} {...(mobile ? {} : { target: '_blank' })} rel="noopener noreferrer"><span>{COPY.end.line}</span></a>
            <div className="pair">
              <button type="button" className="btn btn-sub" onClick={onCopy}><span>{COPY.end.copy}</span></button>
              <button type="button" className="btn btn-sub" onClick={onShare}><span>{COPY.end.share}</span></button>
            </div>
            {manual && <input className="manual-url" readOnly value={url} aria-label="URL" onFocus={(e) => e.currentTarget.select()} />}
          </> : <button type="button" className="btn btn-main" onClick={onGive}><span>{COPY.end.give}</span></button>}
          <div className="links">
            <button type="button" onClick={onAgain}>{gift && !seen ? COPY.end.preview : COPY.end.again}</button>
            {gift && <button type="button" onClick={onGive}>{COPY.end.another}</button>}
          </div>
        </div>
      </div>
      <p className={`toast${toast ? ' is-on' : ''}`} role="status">{toast}</p>
    </section>
  );
}
