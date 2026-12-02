import { render } from 'preact';
import { useState } from 'preact/hooks';
import { bytes } from '../format';
import { Segmented } from '../parts/Segmented';
import { Sheet } from '../parts/Sheet';
import { PauseButton } from './Tiles';

/** The apps' use over a span, oldest first (internal/usage): processor already a share of all cores, memory in bytes. */
export interface Span { at: string[]; cpu: number[]; mem: number[] }
export interface Bar { name: string; value: number; text: string }

export interface MachineProps {
  /** Null: not read yet, or not shown here. */
  disk: { free: number; total: number; low: boolean } | null;
  /** Each app's folder as the nightly backup measured it, biggest first; and when, in words. */
  space: Bar[];
  spaceWhen: string;
  /** The machine's memory in bytes; none where it can't be told. */
  memory?: number;
  memUsed: number | null;
  memBars: Bar[];
  /** The machine's cores; none from an older computer: then the processor is said as of one core. */
  cores?: number;
  cpu: number | null;
  cpuBars: Bar[];
  day: Span | null;
  week: Span | null;
  /** Only on a machine with a battery. */
  power?: { text: string; warn: boolean; why: string[] };
  /** The failing check about the backups, for the Storage card. */
  backups?: { id: string };
  check: (id: string) => void;
  /** The nightly updates, held or not: the old machine card's button. */
  paused: boolean;
  onPause: (paused: boolean) => Promise<void>;
}

type Kind = 'storage' | 'memory' | 'cpu' | 'power';
const sheetId = 'machineSheet';
const sheet = (hidden: boolean) => { const el = document.getElementById(sheetId); if (el) el.hidden = hidden; };
/** "7.5%", "12%", "under 0.1%". */
export const share = (v: number) => (v >= 10 ? `${Math.round(v)}%` : v >= 0.1 || v === 0 ? `${v.toFixed(1)}%` : 'under 0.1%');
const coresText = (cores?: number) => (cores ? (cores === 1 ? 'of one core' : 'of all cores') : 'of one core');

/** A filled line, left to right; nothing for fewer than 2 points. */
function Line({ values, kind, w, h, top, label }: { values: number[]; kind: Kind; w: number; h: number; top?: number; label?: string }) {
  if (values.length < 2) return null;
  const max = top || Math.max(...values) * 1.15 || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - 1 - (Math.min(v, max) / max) * (h - 2)).toFixed(1)}`).join(' ');
  return (
    <svg class={'machineline ' + kind} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
      <polygon class="area" points={`0,${h} ${pts} ${w},${h}`} />
      <polyline class="line" points={pts} vector-effect="non-scaling-stroke" />
    </svg>
  );
}

const Meter = ({ part, kind }: { part: number; kind: Kind }) => <span class={'machinebar ' + kind} aria-hidden="true"><span style={{ width: `${Math.max(1, Math.min(100, part * 100))}%` }} /></span>;

function MachineCard({ kind, label, big, small, note, warn, children, pick }: { kind: Kind; label: string; big: string; small: string; note: string; warn?: boolean; children?: any; pick: (k: Kind) => void }) {
  return (
    <button type="button" class="machinecard" onClick={() => { pick(kind); sheet(false); }}>
      <span class="muted">{label}</span>
      <span><strong>{big}</strong> <span class="muted">{small}</span></span>
      {children}
      <span class={'machinenote ' + (warn ? 'warn' : 'muted')}>{note}</span>
    </button>
  );
}

function Bars({ title, list, kind }: { title: string; list: Bar[]; kind: Kind }) {
  const top = Math.max(...list.map((b) => b.value), 1e-9);
  return list.length ? (
    <>
      <h3>{title}</h3>
      <ul class="machinebars">{list.slice(0, 6).map((b) => <li key={b.name}><span class="machinename">{b.name}</span><Meter part={b.value / top} kind={kind} /><span class="muted">{b.text}</span></li>)}</ul>
    </>
  ) : null;
}

function Over({ kind, p }: { kind: 'cpu' | 'memory'; p: MachineProps }) {
  const [span, setSpan] = useState('day');
  const h = span === 'day' ? p.day : p.week;
  const values = (kind === 'cpu' ? h?.cpu : h?.mem) || [];
  const text = (v: number) => (kind === 'cpu' ? share(v) : bytes(v));
  // The sample under the pointer, said above the line; none: the most it was.
  const [at, setAt] = useState<number | null>(null);
  const on = at !== null && at < values.length ? at : null;
  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setAt(Math.max(0, Math.min(values.length - 1, Math.round(((e.clientX - r.left) / r.width) * (values.length - 1)))));
  };
  const when = (t: string) => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <>
      <Segmented label="How far back" value={span} options={[['day', '24 hours'], ['week', '7 days']]} pick={setSpan} />
      {values.length > 1 ? (
        <>
          <p class="machinepeak"><strong>{text(on === null ? Math.max(...values) : values[on])}</strong> <span class="muted">{on === null ? 'at most' : when(h!.at[on])}</span></p>
          <div class="machineplot" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
          <Line values={values} kind={kind} w={420} h={80} label={`${text(values[values.length - 1])} last, ${text(Math.max(...values))} at most`} />
            {on !== null && <span class="machinehair" style={{ left: `${(on / (values.length - 1)) * 100}%` }} />}
          </div>
        </>
      ) : <p class="muted">Nothing recorded yet.</p>}
    </>
  );
}

function Details({ kind, p }: { kind: Kind; p: MachineProps }) {
  if (kind === 'storage' && p.disk) return (
    <>
      <p>{bytes(p.disk.free)} free of {bytes(p.disk.total)}.</p>
      <Meter part={(p.disk.total - p.disk.free) / p.disk.total} kind="storage" />
      {p.backups && <button type="button" class="stackcheck" onClick={() => { sheet(true); p.check(p.backups!.id); }}><span>Backups need a look</span><span aria-hidden="true">›</span></button>}
      <Bars title="App data folders" list={p.space} kind="storage" />
      {p.space.length > 0 && <p class="muted">Measured {p.spaceWhen}. Photos, media and everything else on the disk are not in this list.</p>}
    </>
  );
  if (kind === 'memory') return (
    <>
      <p>{p.memUsed === null ? 'Not read yet.' : `The apps use ${bytes(p.memUsed)}${p.memory ? ` of ${bytes(p.memory)}` : ''}.`}</p>
      <Over kind="memory" p={p} /><Bars title="Who is using it" list={p.memBars} kind="memory" />
    </>
  );
  if (kind === 'cpu') return (
    <>
      <p>{p.cpu === null ? 'Not read yet.' : `The apps use ${share(p.cpu)} ${p.cores && p.cores > 1 ? `of all ${p.cores} cores` : 'of one core'}.`}</p>
      <Over kind="cpu" p={p} /><Bars title="Busiest apps" list={p.cpuBars} kind="cpu" />
    </>
  );
  return <>{(p.power?.why.length ? p.power.why : [p.power?.text || '']).map((l) => <p key={l}>{l}</p>)}</>;
}

const names: Record<Kind, string> = { storage: 'Storage', memory: 'Memory', cpu: 'Processor', power: 'Power' };

function Machine(p: MachineProps) {
  const [kind, pick] = useState<Kind>('storage');
  const used = p.disk ? p.disk.total - p.disk.free : 0;
  return (
    <section aria-labelledby="thisMachine">
      <div class="machinehead"><h2 id="thisMachine">This machine</h2>{p.paused && <span class="warn">Updates paused</span>}<PauseButton paused={p.paused} onPause={p.onPause} /></div>
      <div class="machinecards">
        {p.disk && <MachineCard kind="storage" label="Storage" big={bytes(p.disk.free)} small="free" pick={pick} warn={!!p.backups || p.disk.low} note={p.disk.low ? 'Nearly full' : p.backups ? 'Backups need a look' : `Of ${bytes(p.disk.total)}`}><span class="machinemid"><Meter part={used / p.disk.total} kind="storage" /></span></MachineCard>}
        <MachineCard kind="memory" label="Memory" big={p.memUsed === null ? '—' : bytes(p.memUsed)} small={p.memory ? `of ${bytes(p.memory)}` : 'in use'} pick={pick} note={p.memUsed !== null && p.memory ? `${share((p.memUsed / p.memory) * 100)} used by the apps` : 'Used by the apps'}><span class="machinemid"><Line values={p.day?.mem || []} kind="memory" w={220} h={40} /></span></MachineCard>
        <MachineCard kind="cpu" label="Processor" big={p.cpu === null ? '—' : share(p.cpu)} small={coresText(p.cores)} pick={pick} note={p.cpuBars.length ? `Busiest: ${p.cpuBars[0].name}` : 'Used by the apps'}><span class="machinemid"><Line values={p.day?.cpu || []} kind="cpu" w={220} h={40} /></span></MachineCard>
        {p.power && <MachineCard kind="power" label="Power" big={p.power.text} small="" pick={pick} warn={p.power.warn} note={p.power.warn ? 'The apps stop when it runs out' : 'From the wall'}><span class="machinemid" /></MachineCard>}
      </div>
      <Sheet id={sheetId} titleId="machineTitle">
        <div class="healthhead"><div><p class="muted">This machine</p><h2 id="machineTitle">{names[kind]}</h2></div><button type="button" class="btn" onClick={() => sheet(true)}>Close</button></div>
        <Details key={kind} kind={kind} p={p} />
      </Sheet>
    </section>
  );
}

/** Draws the cards in el; nothing while they are off (null). */
export function mountMachine(el: HTMLElement, p: MachineProps | null) {
  el.hidden = !p;
  render(p ? <Machine {...p} /> : null, el);
}
