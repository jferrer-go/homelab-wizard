import { Fragment, render, type ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { thisMachine } from '../core';
import { bytes } from '../format';
import { Card } from '../parts/Card';
import { useHoverCard } from '../parts/Hover';
import { keptRestarting } from './stopFor';
import { dismiss, isDismissed, reason } from './dismissed';
import { AppMark } from '../parts/AppMark';
import { Icon } from '../Icon';
import { nightTone, nightWords } from '../backups/Backups';
import { facts, type HealthProps, StartAgent } from '../setup/Health';

/** A day's (or a night's) square, its words in the app's own hover card under it: the browser's own tooltip (title)
 * opened away from the square in the Mac app's window, over the screen's heading (the owner, Nov 28). */
function Square({ tone, words }: { tone: string; words?: string }) {
  const { on, card } = useHoverCard<HTMLElement>(words || '');
  if (!words) return <i class={tone} />;
  return <i class={tone} {...on}>{card}</i>;
}

/** A strip of squares, oldest first, with what it spans under it: padded at the start to `slots` with empty outlines (a
 * night not had yet), so two weeks are fourteen squares of one size whatever the days so far (the owner, Nov 28). */
export function Strip({ squares, slots, label, from, to }: { squares: { key: string; tone: string; words?: string }[]; slots: number; label: string; from: string; to: string }) {
  const pad = Math.max(0, slots - squares.length);
  return (
    <span class="ovstrip">
      <span class={'ovdays' + (slots > 7 ? ' fourteen' : '')} role="img" aria-label={label}>
        {Array.from({ length: pad }, (_, i) => <i key={'pad' + i} class="slot" />)}
        {squares.map((q) => <Square key={q.key} tone={q.tone} words={q.words} />)}
      </span>
      <span class="ovcap muted" aria-hidden="true"><span>{from}</span><span>{to}</span></span>
    </span>
  );
}

export function Tile({ label, value, sub, tone, id, title }: { label: string; value: ComponentChildren; sub: ComponentChildren; tone?: string; id?: string; title?: string }) {
  return (
    <Card kind={'tile' + (tone ? ' ' + tone : '')} id={id} title={title}>
      <div class="label">{label}</div>
      <div class="value">{value}</div>
      <div class="sub">{sub}</div>
    </Card>
  );
}

/** What the apps have saved since the first record, month by month: each
 * recorded day counts its yearly figure over 365, and a day between two
 * records counts the earlier one's. Months newest first. */
export function savedSoFar(history: savings.Point[]): { total: number; since: string; months: { month: string; amount: number }[] } {
  const pts = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const byMonth = new Map<string, number>();
  let total = 0;
  pts.forEach((p, i) => {
    const day = new Date(p.date + 'T12:00:00');
    const next = pts[i + 1] ? new Date(pts[i + 1].date + 'T12:00:00') : new Date(day.getTime() + 864e5);
    for (const d = new Date(day); d < next; d.setDate(d.getDate() + 1)) {
      const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      byMonth.set(month, (byMonth.get(month) || 0) + p.annual / 365);
      total += p.annual / 365;
    }
  });
  const months = [...byMonth].map(([month, amount]) => ({ month, amount })).sort((a, b) => b.month.localeCompare(a.month));
  return { total, since: pts[0]?.date || '', months };
}


/** The phone companion before the scheduled jobs that run it: not counted yet. */
export const awaitingJobs = (a: api.AppStatus) => a.id === 'homelab-companion' && a.state === 'not running';

/** Apps that need a look: unwell, not answering, or not running; not one stopped on purpose (held). */
export function troubleLine(apps: api.AppStatus[]): string {
  const kind = (a: api.AppStatus) => (a.state === 'missing' ? 'missing' : a.state === 'running' ? (a.notAnswering ? 'not answering' : 'unwell') : 'stopped');
  const by = new Map<string, string[]>();
  for (const a of apps) by.set(kind(a), [...(by.get(kind(a)) || []), a.name]);
  return [...by].map(([k, names]) => `${names.length > 3 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ')} ${k}`).join(' · ');
}
/** What Fix repairs: a homelab app missing, an app unwell or not answering, or one whose settings changed (it's
 * recreated with them). The Fix button, the Apps card, each category's amber pill and the app's own row all count
 * this one way (the owner, Nov 29: "Fix 3 apps" over rows that were all green ticks). */
export const needsFix = (a: api.AppStatus) => a.state === 'missing' || a.health === 'unhealthy' || a.health === 'restarting' || !!a.notAnswering || !!a.settingsChanged;
/** What the yellow does for these apps, as its label (the owner, Dec 1: "the yellow should be interactable and then
 * serve as a call to action"): Apply new settings when that is all, Restart for apps unwell or not answering, Start
 * for one missing, else Fix. `more` is the part a narrow window leaves out. */
export function fixAction(apps: api.AppStatus[]): { verb: string; more: string } {
  const whys = new Set(apps.map(reason));
  if (whys.size === 1 && whys.has('settings')) return { verb: 'Apply', more: ' new settings' };
  if (whys.size === 1 && whys.has('missing')) return { verb: 'Start', more: '' };
  if ([...whys].every((w) => w !== 'missing' && w !== 'settings')) return { verb: 'Restart', more: '' };
  return { verb: 'Fix', more: '' };
}
/** The apps Fix has something for, and what, in a few words that fit the card: "AdGuard Home · settings changed",
 * or "3 apps · settings changed" (names on hover: a list of three was cut before the words that say what's wrong). */
export function fixLine(apps: api.AppStatus[]): string {
  const said: Record<string, string> = { missing: 'missing', unhealthy: 'unwell', restarting: 'restarting', 'not-answering': 'not answering', settings: 'settings changed' };
  const whys = new Set(apps.map(reason));
  const who = apps.length === 1 ? apps[0].name : `${apps.length} apps`;
  return `${who} · ${whys.size === 1 ? said[[...whys][0]] || 'need a look' : 'need a look'}`;
}
/** What Home shows in amber: what Fix repairs, less the warnings closed with × (status/dismissed.ts). */
export const attention = (a: api.AppStatus) => needsFix(a) && !isDismissed(a);
// An app an outside stack covers, not running, isn't in trouble: that stack does its job.
export const troubled = (a: api.AppStatus, held: Record<string, stopped.Stop> = {}) => !(a.coveredBy && a.state !== 'running') && (a.health === 'unhealthy' || a.health === 'restarting' || !!a.notAnswering || a.state === 'missing' || (a.state === 'stopped' && (!held[a.id] || keptRestarting(held[a.id]))));

export interface TilesProps {
  status: api.Status;
  /** Each app's state in a few words, as its row says it (AppList's stateOf). */
  words?: (a: api.AppStatus) => string;
  /** Start an app that needs you; Logs and Its page open its page (at its log). */
  start?: (a: api.AppStatus) => void;
  logs?: (a: api.AppStatus) => void;
  open?: (a: api.AppStatus) => void;
  history: savings.Point[];
  /** Pauses (true) or resumes the nightly updates. */
  onPause: (paused: boolean) => Promise<void>;
  /** Opens Find an app (every app and the starter sets), from a homelab with no apps yet. */
  onChoose: () => void;
  backups?: { copied: number; of: number; skipped: string[]; at: string } | null;
  openBackups?: () => void;
  /** This week as the watchdog saw it: a square per day (ok, warn, bad), and when it last checked; null before it's read. */
  week?: { days: string[]; titles?: string[]; checked: string } | null;
  /** The last nights' copies (Backups' squares), oldest first. */
  nights?: backup.Night[];
  /** Starts each stopped app; and shows them all in the list. */
  startAll?: (apps: api.AppStatus[]) => void;
  /** The yellow's action: restarts (or starts) the apps it names, which applies their new settings. */
  fix?: (apps: api.AppStatus[]) => void;
  seeAll?: () => void;
  /** The watchdog's words when the household's devices can't reach AdGuard Home's DNS (this Mac's address moved, say):
   * what changed, then how to fix it for good. Across the top, as the worst news on the page. */
  dns?: string;
  /** The DNS banner's buttons, on this computer: Answer the house (the relay, when the house can't reach AdGuard Home),
   * and AdGuard Home's page. None on a phone. */
  dnsActions?: { answer: () => void; open: () => void };
  /** Pause updates in the machine card: on a phone, which has no More… beside Update apps. On the computer it is
   * in More… only (the owner, Nov 29: on 0.49.2 it sat in This machine, stretched past the card's edge). */
  pauseInCard?: boolean;
  /** This machine's facts as Setup read them (none on a phone): the This Mac card. */
  mac?: HealthProps | null;
  /** On a phone: the computer's free space and power as it sends them (the machine card), for This machine. */
  machine?: MachineFacts | null;
  /** What the apps hold in memory now, in bytes (the usage reading's sum), for the machine card's bar; 0 before it's read. */
  appsMemory?: number;
}

export interface MachineFacts { free: number; total: number; low: boolean; power?: string; keptAwake: boolean; memory?: number; cores?: number; booted?: string }

/** Pause or Resume: disabled while the change is made (the Updates card, where there is no This Mac card). */
export function PauseButton({ paused, onPause }: { paused: boolean; onPause: (paused: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    try {
      await onPause(!paused);
    } finally {
      setBusy(false);
    }
  };
  return <button class="small change" disabled={busy} onClick={click}>{paused ? 'Resume updates' : 'Pause updates'}</button>;
}

/** Memory in GB as the machine's own spec says it (powers of 1024: 32 GB, not 34.4): whole from 10 up, else to a tenth. */
function gb(n: number): string {
  const g = n / 2 ** 30;
  return g >= 10 ? String(Math.round(g)) : g.toFixed(1).replace(/\.0$/, '');
}

export function Tiles({ status: st, history, onPause, onChoose, words, start, logs, open, backups, openBackups, mac, machine, week, nights, startAll, seeAll, fix, appsMemory, dns, dnsActions, pauseInCard }: TilesProps) {
  // No app yet: no 0-of-0 tiles, but what to do first (the empty list hides with it).
  if (!st.apps.length) {
    return (
      <Card kind="emptystate" id="statusEmpty">
        <h2>No apps yet</h2>
        <button class="btn primary" onClick={onChoose}>Find an app</button>
      </Card>
    );
  }
  const running = st.apps.filter((a) => a.state === 'running');
  const counted = st.apps.filter((a) => !awaitingJobs(a)).length;
  const trouble = st.apps.filter((a) => troubled(a, st.stopped));
  const fixing = st.apps.filter(attention);
  const u = st.updates;
  const lower = (w: string) => w.charAt(0).toLowerCase() + w.slice(1);
  const one = trouble.length === 1 ? trouble[0] : null;
  const outages = week ? week.days.filter((d) => d === 'warn' || d === 'bad').length : 0;
  const span = week && week.days.length > 7 ? 'in two weeks' : 'this week';
  const days = week?.days.length || 14;
  // The homelab's own looking-after stopped: no backup, check or update runs. Said across the top, with its Start, not as
  // a line in This Mac's card (the owner, Nov 28: the worst news on the page was its smallest words).
  const agentDown = !!mac && (mac.h.agent === 'stopped' || mac.h.agent === 'quit');
  const shown = nights?.slice(-days) || [];
  // The nights before the first one that copied anything had no backups set up yet: a faint hatched outline with
  // its words, not a grey square beside the red of a night that failed (the owner, Nov 29).
  const firstCopy = ((f) => (f < 0 ? shown.length : f))(shown.findIndex((n) => Object.values(n.apps || {}).includes('copied')));
  // What changed, said first and strong; how to fix it for good, under it.
  const dnsCut = dns ? dns.indexOf('. ') : -1;
  const [dnsWhat, dnsFix] = dns ? (dnsCut > 0 ? [dns.slice(0, dnsCut + 1), dns.slice(dnsCut + 2)] : [dns, '']) : ['', ''];
  const machineWord = thisMachine.replace(/^This/, 'this');
  return (
    <>
      {dns && (
        <Card kind="notice ovbanner" id="statusDNS">
          <span class="ovbannertext"><strong>{dnsWhat}</strong>
            {dnsFix && <span class="muted">{dnsFix}</span>}</span>
          {dnsActions && (
            <span class="ovbanneracts">
              {/* The house can't reach AdGuard Home at all: this computer can answer it itself (the relay). */}
              {/reaches it at/.test(dns) && <button class="primary small" onClick={dnsActions.answer}>Answer the house from {machineWord}</button>}
              <button class="small" onClick={dnsActions.open}>Open AdGuard Home</button>
            </span>
          )}
        </Card>
      )}
      {agentDown && (
        <Card kind="notice ovbanner" id="statusAgentDown">
          <span class="ovbannertext"><strong>Backups and checks are stopped</strong>
            <span class="muted">{mac!.h.agent === 'quit' ? 'Quit stopped them. ' : ''}Nothing is backed up tonight, and no one watches the apps, until they run again.</span></span>
          <StartAgent id="startAgentMac" start={mac!.startAgent} label="Start them" cls="primary small" />
        </Card>
      )}
      <Card kind="tile ovcard" id="statusApps">
        <div class="anthead"><h2>Apps</h2></div>
        <div class={'antfig' + (trouble.length ? ' warn' : '')}>{trouble.length ? <>{running.length}<span class="muted"> of {counted} running</span></> : <>{running.length}<span class="muted"> running</span></>}</div>
        <div class="antline muted">
          {st.missing ? <span class="bad">{st.missing === 1 ? "1 of the homelab's own apps is down" : `${st.missing} of the homelab's own apps are down`}</span>
            : one ? <span class="antwho"><AppMark id={one.id} name={one.name} icon="" small /><span class="antname">{one.name} {lower(words ? words(one) : one.state)}</span></span>
            : trouble.length ? <span class="antwho"><span class="antname">{troubleLine(trouble)}</span></span>
            // Running, but Fix has something for them: named in amber, with × to close it (the owner, Dec 1).
            : fixing.length ? <span class="antwho antfix">{fix
              ? <button type="button" class="pillgo warn" title={fixing.map((a) => a.name).join(', ')} onClick={() => fix(fixing)}>{(({ verb, more }) => `${verb}${more}`)(fixAction(fixing))} · {fixing.length === 1 ? fixing[0].name : `${fixing.length} apps`}</button>
              : <span class="antname warn" title={fixing.map((a) => a.name).join(', ')}>{fixLine(fixing)}</span>}
              <button type="button" class="pillx warn" aria-label="Hide this warning" title="Hide this warning until something new goes wrong" onClick={() => dismiss(fixing)}><Icon name="x" /></button></span>
            : null}
        </div>
        <div class="antfoot">
          {one ? <span class="ovacts">
            {start && one.state !== 'running' && <button type="button" class="primary small" onClick={() => start(one)}><Icon name="start" />Start</button>}
            {logs && one.state !== 'missing' && <button type="button" class="btn small" onClick={() => logs(one)}><Icon name="logs" />Logs</button>}
            {open && <button type="button" class="iconbtn" aria-label={`${one.name}: its page`} title={`${one.name}: its page`} onClick={() => open(one)}><Icon name="more" /></button>}
          </span>
            : trouble.length ? <span class="ovacts">
              {startAll && <button type="button" class="primary small" onClick={() => startAll(trouble)}><Icon name="start" />Start all</button>}
              {seeAll && <button type="button" class="btn small" onClick={seeAll}>See them</button>}
            </span>
            : week ? <Strip squares={week.days.map((d, k) => ({ key: String(k), tone: d, words: week.titles?.[k] }))} slots={week.days.length}
              label={`${span === 'this week' ? 'This week' : 'The last two weeks'}: ${outages ? `${outages} days with an outage` : 'no outage'}`}
              from={`${week.days.length} days ago`} to="Today" />
            : <span class="antempty" />}
        </div>
      </Card>
      <Card kind="tile ovcard" id="statusBackups">
        <div class="anthead"><h2>{openBackups ? <button type="button" class="linkbtn ovtitle" onClick={openBackups}>Backups</button> : 'Backups'}</h2></div>
        <div class={'antfig' + (backups?.skipped.length || agentDown ? ' warn' : '')}>{backups ? <>{backups.copied}<span class="muted"> of {backups.of} copied</span></> : '—'}</div>
        <div class="antline muted">{agentDown ? <span class="bad">None tonight: backups are stopped</span> : backups?.skipped.length ? <span class="warn">{backups.skipped.join(', ')} skipped</span> : null}</div>
        <div class="antfoot">{shown.length ? <Strip squares={shown.map((n, i) => (i < firstCopy && !nightTone(n) ? { key: n.date, tone: 'pre', words: 'Before backups were set up' } : { key: n.date, tone: nightTone(n), words: nightWords(n, (id) => id) }))} slots={days}
          label={`The last ${shown.length} ${shown.length === 1 ? 'night' : 'nights'}`} from={`${days} nights ago`} to="Last night" /> : <span class="antempty" />}</div>
      </Card>
      {mac ? <MacCard mac={mac} facts={machine} appsMemory={appsMemory} updates={u} onPause={onPause} /> : machine?.total ? <MachineCard m={machine} appsMemory={appsMemory} updates={u} onPause={onPause} pause={!!pauseInCard} /> : (
        <Card kind="tile ovcard" id="statusMachine">
          <div class="anthead"><h2>Updates</h2></div>
          <div class="antfig">{u?.paused ? 'Paused' : 'On'}</div>
          <div class="antline muted" />
          <div class="antfoot">{pauseInCard ? <PauseButton paused={!!u?.paused} onPause={onPause} /> : <span class="antempty" />}</div>
        </Card>
      )}
    </>
  );
}

function MachineCard({ m, appsMemory, updates: u, onPause, pause }: { m: MachineFacts; appsMemory?: number; updates: api.Status['updates']; onPause: (paused: boolean) => Promise<void>; pause: boolean }) {
  const power = m.power === 'battery' ? { words: 'On battery', tone: 'warn' } : m.power === 'plugged' && !m.keptAwake ? { words: 'May sleep', tone: 'warn' } : null;
  return <Machine pause={pause} id="statusMachine" name="This machine" free={m.free} total={m.total} low={m.low} line={power ? <span class={power.tone}>{power.words}</span> : null} u={u} onPause={onPause} memory={m.memory} appsMemory={appsMemory} />;
}

function MacCard({ mac, facts: m, appsMemory, updates: u, onPause }: { mac: HealthProps; facts?: MachineFacts | null; appsMemory?: number; updates: api.Status['updates']; onPause: (paused: boolean) => Promise<void> }) {
  const all = facts(mac);
  const stopped = mac.h.agent === 'stopped' || mac.h.agent === 'quit';
  const wrong = all.filter((f) => f.tone !== 'ok' && f.key !== 'disk' && !(stopped && f.key === 'agent')); // a stopped agent is the banner's
  const d = (mac.i.disks || [])[0];
  const name = mac.machine.charAt(0).toUpperCase() + mac.machine.slice(1);
  return (
    <Machine id="statusMac" name={name} free={d?.free || 0} total={d?.total || 0} low={!!d?.low} u={u} onPause={onPause}
      line={<>{wrong.map((f, i) => <Fragment key={f.key}>{i ? ' · ' : ''}<span class={f.tone}>{f.short}</span></Fragment>)}</>}
      memory={m?.memory} appsMemory={appsMemory} />
  );
}

function Machine({ id, name, free, total, low, line, u, onPause, extra, memory, appsMemory, pause }: { id: string; name: string; free: number; total: number; low: boolean; line: ComponentChildren; u: api.Status['updates']; onPause: (paused: boolean) => Promise<void>; extra?: ComponentChildren; memory?: number; appsMemory?: number;
  /** Pause updates in the card: the phone's This machine, which has no More… beside Update apps. */
  pause?: boolean }) {
  const used = total ? Math.min(100, Math.max(1, Math.round(100 * (1 - free / total)))) : 0;
  const share = memory && appsMemory ? Math.min(1, appsMemory / memory) : 0;
  const pct = Math.round(share * 100);
  return (
    <Card kind="tile ovcard" id={id}>
      <div class="anthead"><h2>{name}</h2>{u?.paused ? <span class="warn">Updates paused</span> : null}</div>
      <div class={'antfig' + (low ? ' bad' : '')}>{total ? <>{bytes(free).replace(/ \S+$/, '')}<span class="muted"> {bytes(free).replace(/^\S+ /, '')} free</span></> : '—'}</div>
      <div class="antline muted">{line}{extra}</div>
      <div class="antfoot ovmachine">
        {/* Each figure with its own bar and its own label: the disk under "49 GB free", then memory on a row of its own
            (the owner, Nov 29: "49 GB free" over the memory bar read as the memory's). Pause updates is beside Update
            apps now, in More…, with the other update controls. */}
        {total ? <span class="ovbar diskline"><small class="muted barlabel">Storage</small><span class="antbar" role="img" aria-label={`Storage ${used}% used`}><span style={{ width: `${used}%` }} /></span><small class="muted">{bytes(total - free)} of {bytes(total)} used</small></span> : null}
        {memory ? <span class={'ovbar memline' + (share > 0.85 ? ' warn' : '')}><small class="muted barlabel">Memory</small><span class="antbar" role="meter" aria-label="Memory the apps use" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${Math.max(appsMemory ? 2 : 0, pct)}%` }} /></span><small class="muted">{appsMemory ? `${gb(appsMemory)} of ${gb(memory)} GB` : `${gb(memory)} GB`}</small></span> : null}
        {!total && !memory && <span class="antempty" />}
        {pause && <PauseButton paused={!!u?.paused} onPause={onPause} />}
      </div>
    </Card>
  );
}

/** Draws the tiles into el, updating what changed since the last time. */
export function mountTiles(el: Element, props: TilesProps) {
  render(<Tiles {...props} />, el);
}
