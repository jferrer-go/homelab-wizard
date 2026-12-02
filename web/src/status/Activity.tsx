import { render } from 'preact';
import { useState } from 'preact/hooks';
import { clockText, dayText } from '../format';
import { type Flow, FlowPanel, type Going, runFlow } from './Verdict';

/** One thing that happened: done by someone, an alert sent, or a restore test. */
export interface Happening {
  key: string;
  at: string;
  text: string;
  /** What more is known, shown when its row opens. */
  lines: string[];
  /** The app it is about, to open its page. */
  app?: { id: string; name: string };
  /** Start again an app that was stopped and still is. */
  again?: Flow;
}

export interface ActivityProps {
  /** Newest first; null: not shown here, or not read yet. */
  list: Happening[] | null;
  /** Why it couldn't be read. */
  problem?: string;
  /** Whether the homelab has older lines to read. */
  more: boolean;
  older: () => Promise<void>;
  open: (id: string) => void;
  canChange: boolean;
}

/** "3:04 AM" today, "Yesterday, 3:04 AM", "Mon, 3:04 AM" this past week, "9 Nov, 3:04 AM" before that. */
export function whenText(at: string, now = new Date()): string {
  const d = new Date(at), midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / 86400e3);
  if (days <= 0) return clockText(d);
  if (days === 1) return `Yesterday, ${clockText(d)}`;
  return `${dayText(d, days < 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })}, ${clockText(d)}`;
}

// Three lines at first; Show earlier adds five.
const first = 3, page = 5;

function Line({ h, open, toggle, show, canChange }: { h: Happening; open: boolean; toggle: () => void; show: (id: string) => void; canChange: boolean }) {
  const [going, setGoing] = useState<Going | undefined>();
  return (
    <li>
      <button type="button" class="checkrow actrow" aria-expanded={open} onClick={toggle}>
        <span class="checklabel">{h.text}</span>
        <span class="checkvalue muted">{whenText(h.at)}</span>
        <span class={'checkchev' + (open ? ' on' : '')} aria-hidden="true">›</span>
      </button>
      {open && (
        <div class="checkmore">
          {going ? <FlowPanel g={going} start={() => void runFlow(going.flow, setGoing)} undo={(f) => void runFlow(f, setGoing)} close={() => setGoing(undefined)} /> : (
            <>
              {h.lines.map((l, i) => <p key={i}>{l}</p>)}
              <div class="flowend">
                {h.app && <button type="button" class="btn" onClick={() => show(h.app!.id)}>{h.app.name}</button>}
                {h.again && canChange && <button type="button" class="btn" onClick={() => setGoing({ flow: h.again!, at: 'preview', step: 0 })}>Start it again</button>}
              </div>
            </>
          )}
        </div>
      )}
    </li>
  );
}

function Activity({ list, problem, more, older, open: show, canChange }: ActivityProps) {
  const [count, setCount] = useState(first);
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = (list || []).slice(0, count);
  const earlier = async () => {
    if (count + page > (list || []).length && more) { setBusy(true); try { await older(); } finally { setBusy(false); } }
    setCount(count + page);
  };
  return (
    <section class="activity" aria-labelledby="activityTitle">
      <h2 id="activityTitle">Activity</h2>
      {problem ? <p class="muted">{problem}</p> : rows.length ? (
        <ul class="checks">
          {rows.map((h) => <Line key={h.key} h={h} open={open === h.key} toggle={() => setOpen(open === h.key ? '' : h.key)} show={show} canChange={canChange} />)}
        </ul>
      ) : <p class="muted">Nothing yet.</p>}
      {!problem && (count < (list || []).length || more) && <button type="button" class="linkbtn earlier" disabled={busy} onClick={() => void earlier()}>{busy ? 'Reading…' : 'Show earlier'}</button>}
    </section>
  );
}

/** Draws Activity in el; nothing while it is off or not read. */
export function mountActivity(el: HTMLElement, props: ActivityProps) {
  el.hidden = !props.list && !props.problem;
  render(el.hidden ? null : <Activity {...props} />, el);
}
