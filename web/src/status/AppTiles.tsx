import { render } from 'preact';
import { useState } from 'preact/hooks';
import { Address } from '../parts/Address';
import { Outside, Sheet } from '../parts/Sheet';
import { startedText } from '../format';
import { Plot, type Span, Spans, useSpan } from './Plot';
import { Strip } from './Tiles';
import { type Flow, FlowPanel, type Going, runFlow } from './Verdict';

/** One way to reach an app, tagged by where it works. */
export interface Way { tag: string; url: string; text: string; /** It works on the device looking. */ here: boolean }

/** A tile of the Stack: one of the homelab's apps, or a container of a stack it only watches. */
export interface Tile {
  key: string;
  /** The app's ID, for one the homelab runs. */
  id?: string;
  name: string;
  group: string;
  tone: 'ok' | 'warn' | 'bad' | 'off';
  /** Beside the name on the tile, when it isn't simply running: "Stopped", "Down". */
  note: string;
  /** In the drawer: "Started yesterday at 3:04 AM". */
  status: string;
  what: string;
  ways: Way[];
  /** The failing check about it, whose row in the Status list has the fix. */
  check?: { id: string; text: string };
  /** The stack it belongs to, when it is only watched. */
  watched?: string;
  /** Its processor and memory, read when its drawer is open; mixed: recorded together with another of the same name. */
  use: () => { day: Span | null; week: Span | null; mixed?: boolean };
  /** The watchdog's checks of it, a day each, oldest first; none when it has none. */
  up?: { days: { date: string; ok: number; all: number }[] };
  facts: { label: string; value: string }[];
  /** Stop, or Start when it is stopped; none for a watched one. */
  act?: { label: string; flow: () => Flow };
}

export interface StackProps {
  tiles: Tile[] | null;
  /** The groups' names in order; a watched stack's is "Rusty (watched)". */
  groups: { key: string; label: string }[];
  canChange: boolean;
  /** The machine's cores; none from an older computer. */
  cores?: number;
  copy: (text: string) => Promise<void>;
  open: (url: string) => void;
  page: (id: string) => void;
  check: (id: string) => void;
  /** What was typed in Find an app: opens All apps with it. */
  find: (text: string) => void;
}

const sheetId = 'stackSheet';
const sheet = (hidden: boolean) => { const el = document.getElementById(sheetId); if (el) el.hidden = hidden; };
const said = { ok: 'running', warn: 'needs a look', bad: 'down', off: 'stopped' } as const;

function WayRow({ w, copy, open }: { w: Way; copy: StackProps['copy']; open: StackProps['open'] }) {
  const [done, setDone] = useState('');
  return (
    <li>
      <span class="waytag">{w.tag}</span>
      {w.here ? <button type="button" class="linkbtn wayurl" onClick={() => open(w.url)}><Address text={w.text} /></button> : <span class="wayurl muted"><Address text={w.text} /></span>}
      <button type="button" class="btn" aria-label={`Copy ${w.text}`} onClick={() => copy(w.url).then(() => setDone('Copied'), () => setDone("Couldn't copy"))}>{done || 'Copy'}</button>
    </li>
  );
}

const dayTone = (d: { ok: number; all: number }) => (!d.all ? 'none' : d.ok === d.all ? 'ok' : d.ok ? 'warn' : 'bad');
const dayName = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** How it has been: the watchdog's days, then its processor and memory over a day or a week. */
function Past({ t, p }: { t: Tile; p: StackProps }) {
  const [span, pick] = useSpan();
  const use = t.use(), h = span === 'day' ? use.day : use.week;
  const ok = (t.up?.days || []).reduce((n, d) => n + d.ok, 0), all = (t.up?.days || []).reduce((n, d) => n + d.all, 0);
  return (
    <div class="apppast">
      {t.up && all > 0 && (
        <div class="appup">
          <p>Passed {ok === all ? 'all' : ok.toLocaleString()} {ok === all ? '' : 'of '}{all.toLocaleString()} checks</p>
          <Strip slots={14} from="14 days ago" to="Today" label={`The last two weeks: passed ${ok} of ${all} checks`}
            squares={t.up.days.map((d) => ({ key: d.date, tone: dayTone(d), words: `${dayName(d.date)}: ${d.all ? `${d.ok} of ${d.all} checks passed` : 'not checked'}` }))} />
        </div>
      )}
      {use.mixed ? <p class="muted">Its processor and memory are recorded together with another app of the same name, so they aren’t shown.</p> : (use.day || use.week) && (
        <>
          <Spans span={span} pick={pick} />
          <Plot key={'c' + span} kind="cpu" title={p.cores ? 'Processor, of all cores' : 'Processor, of one core'} h={h} />
          <Plot key={'m' + span} kind="memory" title="Memory" h={h} />
        </>
      )}
      {t.facts.length > 0 && <dl class="appfacts">{t.facts.map((f) => <div key={f.label}><dt class="muted">{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
    </div>
  );
}

function AppDrawer({ t, p }: { t: Tile; p: StackProps }) {
  const [going, setGoing] = useState<Going | undefined>();
  const best = t.ways.find((w) => w.here);
  return (
    <>
      <div class="healthhead">
        <div><p class="muted">{t.group}</p><h2 id="stackTitle">{t.name}</h2></div>
        <button type="button" class="btn" onClick={() => sheet(true)}>Close</button>
      </div>
      <p class="stackstate"><span class={'dot ' + (t.tone === 'off' ? '' : t.tone)} aria-hidden="true" />{t.status}</p>
      {t.check && <button type="button" class={'stackcheck ' + t.tone} onClick={() => { sheet(true); p.check(t.check!.id); }}><span>{t.check.text}</span><span aria-hidden="true">›</span></button>}
      {t.what && <p>{t.what}</p>}
      {t.ways.length ? <ul class="ways">{t.ways.map((w) => <WayRow key={w.url} w={w} copy={p.copy} open={p.open} />)}</ul> : !t.watched && <p class="muted">No web page. It works in the background.</p>}
      <Past t={t} p={p} />
      {going ? <div class="checkmore"><FlowPanel g={going} start={() => void runFlow(going.flow, setGoing)} undo={(f) => void runFlow(f, setGoing)} close={() => setGoing(undefined)} /></div> : (
        <div class="flowend stackacts">
          {best && <button type="button" class="primary small" onClick={() => p.open(best.url)}>Open</button>}
          {t.act && p.canChange && <button type="button" class="btn" onClick={() => setGoing({ flow: t.act!.flow(), at: 'preview', step: 0 })}>{t.act.label}</button>}
          {t.id && <button type="button" class="btn" onClick={() => { sheet(true); p.page(t.id!); }}>More…</button>}
          {t.watched && <span class="muted">Watched only. Managed in {t.watched}.</span>}
        </div>
      )}
    </>
  );
}

function Stack(p: StackProps) {
  const [group, setGroup] = useState('');
  const [pick, setPick] = useState('');
  const tiles = p.tiles || [];
  const now = p.groups.some((g) => g.key === group) ? group : '';
  const shown = now ? tiles.filter((t) => t.group === now) : tiles;
  const sel = tiles.find((t) => t.key === pick);
  return (
    <section class="tilesection" aria-labelledby="theStack">
      <div class="stackhead"><h2 id="theStack">Your apps</h2><span class="muted">{tiles.length === 1 ? '1 app' : `${tiles.length} apps`}</span>
        <input id="stackFind" class="search compact" type="search" placeholder="Find an app" aria-label="Find an app" autocomplete="off" spellcheck={false} onInput={(e) => { const text = e.currentTarget.value; e.currentTarget.value = ''; p.find(text); }} /></div>
      {p.groups.length > 1 && (
        <div class="stackchips" role="group" aria-label="Filter your apps">
          {[{ key: '', label: 'All' }, ...p.groups].map((g) => <button key={g.key} type="button" class={'chip' + (g.key === now ? ' on' : '')} aria-pressed={g.key === now} onClick={() => setGroup(g.key)}>{g.label}</button>)}
        </div>
      )}
      {shown.length ? (
        <ul class="stacktiles">
          {shown.map((t) => (
            <li key={t.key}>
              <button type="button" class="stacktile" title={t.what ? `${t.name}: ${t.what}` : t.name} onClick={() => { setPick(t.key); sheet(false); }}>
                <span class={'dot ' + (t.tone === 'off' ? '' : t.tone)} aria-hidden="true" />
                <span class="stacktext"><span class="stackname">{t.name}</span>{t.what && <span class="stackwhat">{t.what}</span>}</span>
                {t.note ? <span class="muted">{t.note}</span> : <span class="sr">, {said[t.tone]}</span>}
              </button>
            </li>
          ))}
        </ul>
      ) : <p class="muted">No apps yet.</p>}
      <Outside box="stackBox"><Sheet id={sheetId} titleId="stackTitle">{sel ? <AppDrawer key={sel.key} t={sel} p={p} /> : <h2 id="stackTitle">Your apps</h2>}</Sheet></Outside>
    </section>
  );
}

/** Draws the Stack in el; nothing while it is off. */
export function mountStack(el: HTMLElement, p: StackProps) {
  el.hidden = !p.tiles;
  render(p.tiles ? <Stack {...p} /> : null, el);
}

/** "Started at 3:04 AM", "Stopped". */
export const sinceText = (since?: string) => (since ? `Started ${startedText(since)}` : 'Running');
