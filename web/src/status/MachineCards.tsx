import { render } from 'preact';
import { useState } from 'preact/hooks';
import { bytes } from '../format';
import { Outside, Sheet } from '../parts/Sheet';
import { PauseButton } from './Tiles';
import { Line, Plot, share, type Span, Spans, useSpan } from './Plot';

export interface Bar { name: string; value: number; text: string; /** Under it, smaller: what it grew. */ sub?: string }

export interface MachineProps {
  /** Null: not read yet, or not shown here. */
  disk: { free: number; total: number; low: boolean } | null;
  /** Each app's folder as the nightly backup measured it, biggest first; and when, in words. */
  space: Bar[];
  /** What Immich's photos and videos take together; 0 when not known. */
  photos: number;
  /** Where the disk's room goes, biggest first; empty until the first night measured it. */
  spaces: Bar[];
  /** The disk's free space, a value a day, and since when; what it says about filling up. */
  free: number[];
  freeSince: string;
  filling: string;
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
const coresText = (cores?: number) => (cores ? (cores === 1 ? 'of one core' : 'of all cores') : 'of one core');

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

function Bars({ title, list, kind, most = 6 }: { title: string; list: Bar[]; kind: Kind; most?: number }) {
  const top = Math.max(...list.map((b) => b.value), 1e-9);
  return list.length ? (
    <>
      <h3>{title}</h3>
      <ul class="machinebars">{list.slice(0, most).map((b) => <li key={b.name}><span class="machinename">{b.name}</span><Meter part={b.value / top} kind={kind} /><span class="muted">{b.text}</span>{b.sub && <span class="machinesub muted">{b.sub}</span>}</li>)}</ul>
    </>
  ) : null;
}

function Over({ kind, p }: { kind: 'cpu' | 'memory'; p: MachineProps }) {
  const [span, pick] = useSpan();
  return <><Spans span={span} pick={pick} /><Plot kind={kind} h={span === 'day' ? p.day : p.week} /></>;
}

function Details({ kind, p }: { kind: Kind; p: MachineProps }) {
  if (kind === 'storage' && p.disk) return (
    <>
      <p>{bytes(p.disk.free)} free of {bytes(p.disk.total)}.</p>
      <Meter part={(p.disk.total - p.disk.free) / p.disk.total} kind="storage" />
      {p.backups && <button type="button" class="stackcheck" onClick={() => { sheet(true); p.check(p.backups!.id); }}><span>Backups need a look</span><span aria-hidden="true">›</span></button>}
      {p.free.length > 1 && (
        <>
          <h3>Free space since {p.freeSince}</h3>
          <Line values={p.free} kind="memory" w={400} h={80} top={p.disk.total} label={`Free space by day, from ${bytes(p.free[0])} to ${bytes(p.free[p.free.length - 1])}`} />
          <p class="muted">{p.filling}</p>
        </>
      )}
      <Bars title="Where the space goes" list={p.spaces} kind="storage" most={14} />
      {!p.spaces.length && (p.photos > 0 || p.space.length > 0) && <Bars title="What the homelab measured" list={[
        ...(p.photos ? [{ name: 'Photos (Immich)', value: p.photos, text: bytes(p.photos) }] : []),
        ...(p.space.length ? [{ name: 'App data', value: p.space.reduce((n, b) => n + b.value, 0), text: bytes(p.space.reduce((n, b) => n + b.value, 0)) }] : []),
      ]} kind="storage" />}
      <Bars title="Biggest app data folders" list={p.space} kind="storage" />
      {(p.photos > 0 || p.space.length > 0) && <p class="muted">Measured {p.spaceWhen}. {p.spaces.length ? 'The system’s own files and other folders are not measured.' : 'Media, Docker’s images and everything else on the disk are measured with the next nightly backup.'}</p>}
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
      <Outside box="machineBox"><Sheet id={sheetId} titleId="machineTitle">
        <div class="healthhead"><div><p class="muted">This machine</p><h2 id="machineTitle">{names[kind]}</h2></div><button type="button" class="btn" onClick={() => sheet(true)}>Close</button></div>
        <Details key={kind} kind={kind} p={p} />
      </Sheet></Outside>
    </section>
  );
}

/** Draws the cards in el; nothing while they are off (null). */
export function mountMachine(el: HTMLElement, p: MachineProps | null) {
  el.hidden = !p;
  render(p ? <Machine {...p} /> : null, el);
}
