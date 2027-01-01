import { useEffect, useRef, useState, type FormEvent } from 'react';
import { COPY } from '../copy';
import { NAME_LIMIT, addressee, graphemes, nameLength, normalizeName, sanitize, type Addressee } from '../lib/name';

const tidy = (text: string) => graphemes(sanitize(text)).slice(0, NAME_LIMIT).join('');

/** ソフトキーボードが出ている間も、見えている範囲の中に編み地・入力欄・ボタンを収める */
function useVisibleArea() {
  useEffect(() => {
    const view = window.visualViewport, root = document.documentElement;
    if (!view) return;
    const update = () => {
      root.style.setProperty('--view-h', `${Math.round(view.height)}px`);
      root.style.setProperty('--view-y', `${Math.round(view.offsetTop)}px`);
      root.classList.toggle('is-typing', window.innerHeight - view.height > 120);
    };
    update();
    view.addEventListener('resize', update); view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update); view.removeEventListener('scroll', update);
      root.classList.remove('is-typing'); root.style.removeProperty('--view-h'); root.style.removeProperty('--view-y');
      window.scrollTo(0, 0);
    };
  }, []);
}

/** 打った名前が、そのまま目の前で編まれていく。making: 映像を見終えた人が次の人へ贈るとき */
export function NameForm({ busy, making, onType, onSubmit }: { busy: boolean; making: boolean; onType: (who: Addressee | null) => void; onSubmit: (name: string) => void }) {
  const [value, setValue] = useState('');
  const [full, setFull] = useState(false);
  const composing = useRef(false), input = useRef<HTMLInputElement>(null);
  useVisibleArea();
  const name = normalizeName(value), who = addressee(value);

  useEffect(() => { if (!busy) onType(name ? addressee(name) : null); }, [name, busy, onType]);

  const accept = (raw: string) => { setFull(nameLength(sanitize(raw)) > NAME_LIMIT); setValue(tidy(raw)); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (composing.current || busy) return; // 変換を確定しただけの Enter では始めない
    const final = normalizeName(input.current?.value ?? value);
    if (!final) { input.current?.focus(); return; }
    input.current?.blur();
    onSubmit(final);
  };

  return (
    <section className={`screen-ui naming${busy ? ' is-busy' : ''}`} aria-busy={busy}>
      <div className="slot" />
      <form onSubmit={submit} noValidate className="panel">
        <h1 className="heading">{COPY.name.heading.map((l) => <span key={l}>{l}</span>)}</h1>
        <p className="lead">{COPY.name.description}</p>
        <div className="field">
          <input
            ref={input} type="text" name="recipient" aria-label={COPY.name.label} aria-describedby="hint" placeholder={COPY.name.placeholder} value={value}
            enterKeyHint="go" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-1p-ignore="" data-lpignore="true" disabled={busy}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={(e) => { composing.current = false; accept(e.currentTarget.value); }}
            onChange={(e) => {
              // 変換中の文字には手を触れない（日本語入力が途切れるため）
              if (composing.current || (e.nativeEvent as InputEvent).isComposing) setValue(e.target.value); else accept(e.target.value);
            }}
          />
        </div>
        <p className="hint" id="hint" aria-live="polite">{full ? COPY.name.limit(NAME_LIMIT) : name ? COPY.name.preview(who.name + who.suffix) : COPY.name.hint}</p>
        <button type="submit" className="btn btn-main" disabled={!name || busy}><span>{making ? COPY.name.make : COPY.name.button}</span></button>
        <p className="note">{COPY.name.note}</p>
      </form>
      <p className="sr" role="status">{busy ? COPY.name.preparing : ''}</p>
    </section>
  );
}
