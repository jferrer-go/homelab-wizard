import { render } from 'preact';
import { ago } from '../format';

/** A stack run outside the homelab (data/outside.json), on Home: read only. The homelab never starts, stops, restarts or updates it, so its rows have no buttons and open no page. */
export interface OutsideProps {
  stacks: outside.View[];
  /** The watchdog's last run: its failing checks name the stacks' mounts, jobs and addresses ("Rusty: TorBox mount"). Null until it is read. */
  watch: health.Summary | null;
}

/** "Radarr4k" from "radarr4k": a service's name as a row shows it. */
const serviceLabel = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "up 9 minutes", "up 5 hours", "up 3 days", as the apps' rows say it. */
export function upFor(since: string, now = Date.now()): string {
  const mins = Math.max(0, Math.round((now - new Date(since).getTime()) / 60000)), hours = Math.round(mins / 60);
  return mins < 60 ? (mins <= 1 ? 'up a minute' : `up ${mins} minutes`) : hours < 48 ? (hours === 1 ? 'up an hour' : `up ${hours} hours`) : `up ${Math.round(hours / 24)} days`;
}

/** Why it stopped, from the watchdog's words: "exit code 1" from "stopped (exit code 1)", "it ran out of memory" from "stopped: it ran out of memory"; "" for a plain "stopped". */
export const stopReason = (problem?: string) => (problem || '').replace(/^stopped:?\s*/, '').replace(/^\((.*)\)$/, '$1');

/** A container's dot and words: [class, first words, the rest (muted)]. */
export function containerWords(c: outside.ContainerView): [string, string, string] {
  switch (c.state) {
    case 'running': return ['ok', 'Running', c.since ? upFor(c.since) : ''];
    case 'starting': return ['warn', 'Starting', ''];
    case 'unhealthy': return ['bad', 'Unhealthy', c.since ? upFor(c.since) : ''];
    case 'restarting': return ['bad', 'Keeps restarting', ''];
    case 'stopped': return ['bad', 'Stopped', [stopReason(c.problem), c.stoppedAt ? ago(c.stoppedAt) : ''].filter(Boolean).join(', ')];
    case 'kept stopped': return ['', 'Stopped on purpose', c.stoppedAt ? `ran ${ago(c.stoppedAt)}` : ''];
    case 'gone': return ['bad', 'Container gone', ''];
  }
  return ['', c.state, c.problem || ''];
}

/** A check's dot and words, from the watchdog's last run: failing, passed, or not run yet. */
export function checkWords(name: string, watch: health.Summary | null): [string, string, string] {
  const failing = (watch?.failing || []).find((f) => f.name === name);
  if (failing) return ['bad', 'Failing', failing.problem];
  if (!watch || !watch.lastRun || watch.lastRun.startsWith('0001')) return ['', 'Not checked yet', ''];
  return ['ok', 'Passed', ''];
}

/** How many need a look: containers in trouble, and failing checks. */
export function troubles(v: outside.View, watch: health.Summary | null): number {
  return v.containers.filter((c) => containerWords(c)[0] === 'bad').length + (v.checks || []).filter((n) => checkWords(n, watch)[0] === 'bad').length;
}

function Row({ name, words, detail }: { name: string; words: [string, string, string]; detail?: string }) {
  const [cls, head, rest] = words;
  return (
    <tr>
      <td><strong>{name}</strong>{detail && <span class="local">{detail}</span>}</td>
      <td class="state"><span class="statehead"><span class={'dot ' + cls} />{head}</span>{rest && <span class="local">{rest}</span>}</td>
    </tr>
  );
}

function Stack({ v, watch }: { v: outside.View; watch: health.Summary | null }) {
  const n = troubles(v, watch);
  const running = v.containers.filter((c) => c.state === 'running').length;
  const counted = v.containers.filter((c) => c.state !== 'kept stopped').length;
  const prefix = v.name + ': ';
  const checked = watch?.lastRun && !watch.lastRun.startsWith('0001') ? `checked ${ago(watch.lastRun)}` : '';
  const summary = n ? (n === 1 ? '1 needs a look' : `${n} need a look`) : `${running} of ${counted} running${checked ? ', ' + checked : ''}`;
  return (
    <section class="outsidestack" aria-label={v.name} data-project={v.project}>
      <div class="statusbar">
        <h2 class="statushead">{v.name}</h2>
        <div class={'muted statusline' + (n ? ' bad' : '')}>{summary}. Watched only: the homelab never starts, stops or updates it.</div>
      </div>
      <table class="grouped outside">
        <thead><tr><th>App</th><th>State</th></tr></thead>
        <tbody>
          {v.containers.length === 0 && !(v.checks || []).length && <tr class="nomatch"><td colSpan={2}>No containers in its Compose project ({v.project}).</td></tr>}
          {v.containers.map((c) => <Row key={'c:' + c.service} name={serviceLabel(c.service)} words={containerWords(c)} detail={c.restarts ? (c.restarts === 1 ? 'restarted once' : `restarted ${c.restarts} times`) : undefined} />)}
          {(v.checks || []).map((name) => <Row key={'k:' + name} name={serviceLabel(name.startsWith(prefix) ? name.slice(prefix.length) : name)} words={checkWords(name, watch)} />)}
        </tbody>
      </table>
    </section>
  );
}

export function Outside({ stacks, watch }: OutsideProps) {
  if (!stacks.length) return null;
  return <>{stacks.map((v) => <Stack key={v.project} v={v} watch={watch} />)}</>;
}

export function mountOutside(el: HTMLElement, props: OutsideProps) {
  el.hidden = !props.stacks.length;
  render(<Outside {...props} />, el);
}
