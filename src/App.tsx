import { useCallback, useEffect, useRef, useState } from 'react';
import { COPY } from './copy';
import { Director } from './director';
import { addressee, called, type Addressee } from './lib/name';
import { giftName } from './lib/share';
import { Captions } from './ui/Captions';
import { EndCard, type Gift } from './ui/EndCard';
import { NameForm } from './ui/NameForm';
import { VolumeControl } from './ui/VolumeControl';
import { fit } from './ui/fit';

type Phase = 'opening' | 'name' | 'preparing' | 'film' | 'end';

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [director] = useState(() => new Director());
  const [phase, setPhase] = useState<Phase>('opening');
  /** この URL を受け取った人。贈られた URL でなければ null */
  const [to] = useState<Addressee | null>(() => { const n = giftName(); return n ? addressee(n) : null; });
  /** これから贈る相手 */
  const [gift, setGift] = useState<Gift | null>(null);
  const [star, setStar] = useState<Addressee | null>(null);
  const [flat, setFlat] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [watched, setWatched] = useState(false);
  const [take, setTake] = useState(0);
  const from = useRef<Phase>('opening');

  useEffect(() => { director.onFlat = () => setFlat(true); director.onWait = setWaiting; director.onEnd = () => { setPhase('end'); setWatched(true); }; }, [director]);
  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { director }); return director.mount(canvas.current!, flat); }, [director, flat]);

  // 最初の画面を出し終えてから、音楽と、名前を編むための書体を裏で用意する
  useEffect(() => {
    void document.fonts?.load('700 60px "Maru UI"', '2027').then(() => director.refresh(), () => undefined);
    const id = window.setTimeout(() => {
      director.sound.preload('open'); director.sound.preload('film'); director.sound.preload('ambient');
      void director.loadFont(to ? to.name + to.suffix : 'さん');
    }, 500);
    return () => window.clearTimeout(id);
  }, [director, to]);

  // 開いたまま別の人宛ての URL に移ったら、その人宛てとして最初から
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  const start = useCallback(async (who: Addressee, at: Phase) => {
    from.current = at;
    director.sound.unlock(); director.sound.chime();
    setStar(who); setPhase('preparing');
    await director.prepare(who);
    director.hang(who);
    director.play();
    setTake((n) => n + 1); setPhase('film');
  }, [director]);

  const naming = useCallback(() => { director.sound.unlock(); director.sound.chime(); director.hang(null); director.rest(); setPhase('name'); }, [director]);
  const open = useCallback(() => { if (to) void start(to, 'opening'); else naming(); }, [naming, start, to]);
  const type = useCallback((who: Addressee | null) => director.hang(who), [director]);
  const submit = useCallback((name: string) => {
    const who = { ...addressee(name), typed: name };
    setGift(who);
    if (!watched) { void start(who, 'name'); return; }
    director.sound.unlock(); director.sound.chime(); director.hang(who); director.rest();
    setPhase('end');
  }, [director, start, watched]);
  const again = useCallback(() => void start(gift ?? star!, 'end'), [gift, star, start]);

  const busy = phase === 'preparing', shown = busy ? from.current : phase;
  const lines = to ? COPY.opening.to(called(to)) : COPY.opening.plain;
  return (
    <div className={`app phase-${phase}${flat ? ' is-flat' : ''}`}>
      <canvas ref={canvas} key={flat ? 'flat' : 'gl'} className="fabric" aria-hidden="true" />
      <main>
        {shown === 'opening' && (
          <section className={`screen-ui opening${busy ? ' is-busy' : ''}`} aria-busy={busy}>
            <div className="slot" />
            <div className="panel">
              <h1 className="heading">{lines.map((l) => <span key={l} style={fit(l)}>{l}</span>)}</h1>
              <button type="button" className="btn btn-main" onClick={open} disabled={busy}><span>{COPY.opening.button}</span></button>
              <p className="note">{COPY.opening.note}</p>
            </div>
          </section>
        )}
        {shown === 'name' && <NameForm key={take} busy={busy} making={watched} onType={type} onSubmit={submit} />}
        {shown === 'film' && star && <Captions key={take} director={director} name={star.name + star.suffix} />}
        {(shown === 'film' || shown === 'end') && star && <div key="end" className={busy ? 'is-busy' : ''}><EndCard director={director} filming={phase === 'film'} gift={gift} seen={gift === star} onAgain={again} onGive={naming} /></div>}
      </main>
      {phase === 'film' && watched && <button type="button" className="skip" onClick={() => director.skip()}>{COPY.skip}</button>}
      <VolumeControl sound={director.sound} quiet={phase === 'film'} />
      {waiting && phase === 'film' && <button type="button" className="resume" onClick={() => director.sound.unlock()}>{COPY.resume}</button>}
    </div>
  );
}
