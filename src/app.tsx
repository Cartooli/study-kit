import { createContext } from 'preact';
import { useContext, useEffect, useState } from 'preact/hooks';
import { DeckView } from './deck.tsx';
import { dailyIcs, IMPORT_MAX_BYTES } from './io.ts';
import { LoadView, makeSampleSet } from './load.tsx';
import { ReviewView } from './review.tsx';
import * as store from './store.ts';
import type { Deck, Source } from './types.ts';
import { download } from './util.ts';

export const SettingsCtx = createContext<{ settings: store.Settings; set: <K extends keyof store.Settings>(k: K, v: store.Settings[K]) => void }>(null!);
export const useSettings = () => useContext(SettingsCtx);

declare const __APP_VERSION__: string;
export const VERSION = __APP_VERSION__;
export const SINGLE = import.meta.env.MODE === 'single';

export type Route = { parts: string[]; q: URLSearchParams };
const parseHash = (): Route => {
  const [path, q = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(q) };
};
export const go = (path: string) => (location.hash = '#/' + path);

// Install prompt + service-worker update state are set from main.tsx.
export const shell = { installEvent: null as null | { prompt(): void }, updateReady: false, applyUpdate: () => {} };

export function App({ initial }: { initial: store.Settings }) {
  const [route, setRoute] = useState(parseHash);
  const [settings, setSettings] = useState(initial);
  const [, bump] = useState(0);
  useEffect(() => {
    const onHash = () => {
      setRoute(parseHash());
      document.getElementById('main')?.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
    const onShell = () => bump(n => n + 1);
    addEventListener('hashchange', onHash);
    addEventListener('sk-shell', onShell);
    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('sk-shell', onShell);
    };
  }, []);
  const set = <K extends keyof store.Settings>(k: K, v: store.Settings[K]) => {
    const next = { ...settings, [k]: v };
    setSettings(next);
    store.applySettings(next);
    store.saveSetting(k, v);
  };
  const [p0, p1, p2] = route.parts;
  let view;
  if (p0 === 'new') view = <LoadView />;
  else if (p0 === 'deck' && p1) view = <DeckView id={p1} tab={p2 ?? 'check'} q={route.q} />;
  else if (p0 === 'review') view = <ReviewView />;
  else if (p0 === 'settings') view = <SettingsView />;
  else view = <Home />;
  const here = (p: string) => (p0 ?? '') === p ? 'page' : undefined;
  return (
    <SettingsCtx.Provider value={{ settings, set }}>
      <a class="skip" href="#main" onClick={e => (e.preventDefault(), document.getElementById('main')?.focus())}>Skip to content</a>
      <header class="top">
        <a class="brand" href="#/"><Mark />Study Kit</a>
        <nav aria-label="Main">
          <a class="btn" href="#/" aria-current={here('')}>Home</a>
          <a class="btn" href="#/new" aria-current={here('new')}>New</a>
          <a class="btn" href="#/review" aria-current={here('review')}>Review</a>
          <a class="btn" href="#/settings" aria-current={here('settings')}>Settings</a>
        </nav>
      </header>
      {!store.persistent && (
        <div class="banner" role="status">
          <span>This browser won't remember your cards. Use <strong>Save progress file</strong> before closing.</span>
          <button onClick={async () => download('study-kit-progress.studykit.json', await store.exportAll(), 'application/json')}>Save progress file</button>
        </div>
      )}
      {shell.updateReady && (
        <div class="banner" role="status">
          <span>Update ready — reload when you're done.</span>
          <button onClick={() => shell.applyUpdate()}>Reload now</button>
        </div>
      )}
      <main id="main" tabIndex={-1} class={p0 ? undefined : 'wide'}>{view}</main>
      <footer class={p0 ? undefined : 'wide'}>
        <p>Study Kit {VERSION}{SINGLE ? ' (offline file)' : ''} · Free · Built by rules, not AI · Your files never leave this device.</p>
        <p>
          Operated by MLN Learning LLC ·{' '}
          <a href="https://www.studyspine.org/privacy">Privacy Policy</a> ·{' '}
          <a href="https://www.studyspine.org/terms">Terms of Service</a> ·{' '}
          <a href="https://www.studyspine.org/contact">Contact</a>
        </p>
      </footer>
    </SettingsCtx.Provider>
  );
}

function Home() {
  const { settings } = useSettings();
  const [decks, setDecks] = useState<{ deck: Deck; source?: Source; due: number }[] | null>(null);
  const [dueTotal, setDueTotal] = useState(0);
  const [iosTip, setIosTip] = useState(false);
  useEffect(() => {
    (async () => {
      const ds = (await store.all<Deck>('decks')).sort((a, b) => b.updatedAt - a.updatedAt);
      const rows = await Promise.all(ds.map(async deck => ({ deck, source: await store.get<Source>('sources', deck.sourceIds[0]), due: (await store.buildQueue(settings, deck.id)).length })));
      const due = (await store.buildQueue(settings)).length;
      setDueTotal(due);
      setDecks(rows);
    })();
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    const standalone = (navigator as { standalone?: boolean }).standalone || matchMedia('(display-mode: standalone)').matches;
    try {
      if (ios && !standalone && !SINGLE && !localStorage.getItem('studykit:iosTip')) setIosTip(true);
    } catch { /* storage blocked: skip the tip */ }
  }, []);
  const dismissTip = () => {
    setIosTip(false);
    try { localStorage.setItem('studykit:iosTip', '1'); } catch { /* storage blocked */ }
  };
  const [sampleBusy, setSampleBusy] = useState(false);
  const [sampleError, setSampleError] = useState('');
  const trySample = async () => {
    setSampleBusy(true);
    setSampleError('');
    try {
      go(`deck/${await makeSampleSet()}/flip`);
    } catch (e) {
      setSampleError((e as Error).message);
      setSampleBusy(false);
    }
  };
  const tip = iosTip && (
    <div class="card row">
      <span>To use Study Kit offline on this iPhone or iPad, tap Share, then <strong>Add to Home Screen</strong>.</span>
      <button onClick={dismissTip}>Got it</button>
    </div>
  );
  const install = shell.installEvent && <button class="link" onClick={() => shell.installEvent?.prompt()}>Install app</button>;

  const howItWorks = (
    <section class="how" aria-labelledby="how-heading">
      <h2 id="how-heading">How it works</h2>
      <p class="lede">Study Kit turns material you open on this device into flashcards, quizzes and a printable practice test. Nothing is uploaded.</p>
      <ol class="steps" role="list">
        <li><span class="n" aria-hidden="true">01</span><div><h3>Open your material</h3><p>A PDF, Word or PowerPoint file, plain text, or notes you paste in.</p></div></li>
        <li><span class="n" aria-hidden="true">02</span><div><h3>Check the cards</h3><p>Every card comes from your own sentences. Edit or delete any before you study.</p></div></li>
        <li><span class="n" aria-hidden="true">03</span><div><h3>Review when cards are due</h3><p>Cards come back just before you're likely to forget them, a few at a time.</p></div></li>
      </ol>
    </section>
  );

  // Empty-home chrome does not need IndexedDB. Render it while decks load so the footer
  // stays put (CLS). Returning users with saved sets swap to the list once ready.
  if (decks === null || !decks.length)
    return (
      <div class="home" aria-busy={decks === null ? 'true' : undefined}>
        <section class="hero">
          <div class="hero-copy">
            <h1 class="display">Turn your notes into flashcards and quizzes.</h1>
            <p class="lede">Open a handout, notes, an essay or a PDF. Study Kit makes flashcards, quizzes and a printable practice test from it. No account, and your file never leaves this device.</p>
            <div class="row">
              <a class="btn primary lg" href="#/new">Make a study set</a>
              <button class="lg" disabled={decks === null || sampleBusy} onClick={trySample}>{sampleBusy ? 'Making the sample…' : 'Try a sample'}</button>
            </div>
            {sampleError && <p class="error" role="alert">{sampleError}</p>}
            <p class="fine">Free · Works offline · Built by rules, not AI{install && <> · {install}</>}</p>
          </div>
          <figure class="example" aria-label="Example: a sentence from a reading becomes a flashcard">
            <figcaption class="eyebrow">From the sample reading</figcaption>
            <blockquote class="from"><mark>Condensation</mark> is the change from water vapor back into tiny liquid droplets.</blockquote>
            <p class="eyebrow">Becomes a flashcard</p>
            <div class="minicard">
              <span class="face">Condensation</span>
              <span class="rule" aria-hidden="true" />
              <span class="face back">The change from water vapor back into tiny liquid droplets</span>
            </div>
          </figure>
        </section>
        {decks !== null && tip}
        {howItWorks}
      </div>
    );

  return (
    <div class="stack">
      <div class="home-head">
        <h1>Your study sets</h1>
        <a class={dueTotal > 0 ? 'btn' : 'btn primary'} href="#/new">Make a study set</a>
      </div>
      {tip}
      <div class="card row due">
        {dueTotal > 0 ? (
          <>
            <span class="big" aria-hidden="true">{dueTotal}</span>
            <span>{dueTotal === 1 ? 'card' : 'cards'} due today</span>
            <a class="btn primary" href="#/review">Review now</a>
          </>
        ) : <span class="muted">No cards due today. Open any set below to flip or quiz.</span>}
      </div>
      <ul class="cards plain decks" role="list">
        {decks.map(({ deck, source, due }) => (
          <li class="card" key={deck.id}>
            <a href={`#/deck/${deck.id}/check`}><strong>{deck.title}</strong></a>
            <p class="muted">
              {source ? `${TYPE_LABEL[source.docType]} · ${source.stats.words.toLocaleString()} words · ` : ''}
              {deck.itemIds.length} items · {due} due
            </p>
          </li>
        ))}
      </ul>
      {install && <p class="fine">{install}</p>}
      {howItWorks}
    </div>
  );
}

const Mark = () => (
  <svg class="mark" viewBox="0 0 512 512" width="28" height="28" aria-hidden="true">
    <rect width="512" height="512" rx="96" fill="#2563eb" />
    <rect x="132" y="150" width="248" height="168" rx="20" fill="#93c5fd" />
    <rect x="112" y="194" width="288" height="184" rx="22" fill="#fff" />
    <rect x="152" y="246" width="208" height="20" rx="10" fill="#2563eb" />
    <rect x="152" y="294" width="140" height="20" rx="10" fill="#93c5fd" />
  </svg>
);

export const TYPE_LABEL: Record<Source['docType'], string> = { lesson: 'Lesson plan', reading: 'Reading', essay: 'Essay', notes: 'Notes', homework: 'Homework / worksheet', math: 'Math-heavy' };

function SettingsView() {
  const { settings, set } = useSettings();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [time, setTime] = useState('18:00');
  useEffect(() => { store.storageEstimate().then(setUsage); }, []);
  const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
  const onImport = async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    if (f.size > IMPORT_MAX_BYTES) return setMsg('That file is over 25 MB.');
    try {
      const n = await store.importText(await f.text());
      setMsg(`Opened ${n} study set${n === 1 ? '' : 's'}.`);
    } catch (err) {
      setMsg((err as Error).message);
    }
  };
  const wipe = async () => {
    if (!confirm('Delete everything in Study Kit? This removes every study set, card and review history on this device.')) return;
    await store.wipeEverything();
    location.hash = '#/';
    location.reload();
  };
  return (
    <div class="stack">
      <h1>Settings</h1>
      <fieldset>
        <legend>Reading</legend>
        <label class="check">Theme
          <select value={settings.theme} onChange={e => set('theme', (e.target as HTMLSelectElement).value as store.Settings['theme'])}>
            <option value="system">Match device</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </label>
        <label class="check">Text size {settings.textSize}%
          <input type="range" min={100} max={200} step={10} value={settings.textSize} onInput={e => set('textSize', +(e.target as HTMLInputElement).value)} />
        </label>
        <label class="check"><input type="checkbox" checked={settings.spacing} onChange={e => set('spacing', (e.target as HTMLInputElement).checked)} /> Extra letter and line spacing</label>
      </fieldset>
      <fieldset>
        <legend>Review</legend>
        <label class="check">New cards per day
          <input type="number" min={0} max={100} value={settings.newPerDay} onChange={e => set('newPerDay', Math.max(0, Math.min(100, +(e.target as HTMLInputElement).value || 0)))} />
        </label>
        <label class="check"><input type="checkbox" checked={settings.hints} onChange={e => set('hints', (e.target as HTMLInputElement).checked)} /> Show fill-in-the-blank hints</label>
        <div class="row">
          <label class="check">Daily reminder at <input type="time" value={time} onInput={e => setTime((e.target as HTMLInputElement).value)} /></label>
          <button onClick={() => { const [h, m] = time.split(':').map(Number); download('study-kit-reminder.ics', dailyIcs(h || 0, m || 0, store.uid()), 'text/calendar'); }}>Add to my calendar</button>
        </div>
        <p class="muted">Downloads a calendar file. Study Kit never sends notifications.</p>
      </fieldset>
      <fieldset>
        <legend>Your data</legend>
        <p>{store.persistent ? 'Saved in this browser only.' : "This browser isn't saving your cards. Save a progress file before closing."}{usage && ` Using ${mb(usage.usage)} of ${mb(usage.quota)}.`}</p>
        {usage && usage.usage / usage.quota > 0.8 && <p class="error">Storage is over 80% full. Export your study sets and delete ones you're done with.</p>}
        <div class="row">
          <button onClick={async () => download('study-kit-progress.studykit.json', await store.exportAll(), 'application/json')}>Save progress file</button>
          <label class="btn">Open progress file<input type="file" accept=".json,application/json" class="skip" onChange={onImport} /></label>
        </div>
        <p role="status">{msg}</p>
        <button class="danger" onClick={wipe}>Delete everything in Study Kit</button>
      </fieldset>
      <fieldset>
        <legend>About</legend>
        <p>Study Kit {VERSION}. Free, offline, built by rules, not AI. Nothing you open is uploaded.</p>
        <p>Check for updates at studyspine.org/study-kit.</p>
        <p>Free for students, families, teachers and schools. Commercial use needs a license from MLN Learning LLC.{!SINGLE && <> <a href="/third-party-notices.txt">Third-party notices</a>.</>}</p>
        <p>Study Kit is operated by MLN Learning LLC as part of StudySpine. The StudySpine <a href="https://www.studyspine.org/privacy">Privacy Policy</a> and <a href="https://www.studyspine.org/terms">Terms of Service</a> apply. Questions go through the <a href="https://www.studyspine.org/contact">contact form</a>.</p>
      </fieldset>
    </div>
  );
}
