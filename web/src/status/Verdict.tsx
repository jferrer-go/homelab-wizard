import { render } from 'preact';
import { useState } from 'preact/hooks';
import { Sheet } from '../parts/Sheet';

/** The companion's Verdict call (internal/verdict): the worst thing that is true, and the checks that apply here. */
export interface HealthFix { label: string; kind: 'flow' | 'settings' | 'drawer'; target: string }
export interface HealthCheck { id: string; label: string; state: 'ok' | 'warn' | 'bad' | 'note'; value: string; why: string[]; fix: HealthFix | null; counts: boolean; apps?: string[]; outside?: string[] }
export interface HealthAnswer {
  machine: { name: string; word: string };
  verdict: 'down' | 'look' | 'good';
  headline: string;
  counts: { failing: number; total: number };
  checks: HealthCheck[];
}

/** What a fix does here: run it, or null when this page can't (its words say what to do instead). One that only goes
 * to another screen says so in label, never the action it doesn't take. */
export type FixRunner = (check: HealthCheck) => { run: () => void | Promise<void>; changes: boolean; label?: string } | null;

export interface VerdictProps {
  /** Null: not read yet, or not shown here. */
  answer: HealthAnswer | null;
  /** Whether this device may change things. */
  canChange: boolean;
  fix: FixRunner;
}

/** "3 of 7 checks need a look", "1 of 7 checks needs a look", "All 7 checks pass". */
export const countLine = ({ failing, total }: HealthAnswer['counts']) =>
  failing ? `${failing} of ${total} checks ${failing === 1 ? 'needs' : 'need'} a look` : `All ${total} checks pass`;

// A mark for each state, beside its value in words: never colour alone.
const marks = { ok: '✓', warn: '!', bad: '✕', note: '○' } as const;
const said = { ok: 'Fine', warn: 'Needs a look', bad: 'Down', note: 'Note' } as const;
const tone = { down: 'bad', look: 'warn', good: 'ok' } as const;

const sheetId = 'healthSheet';
const openSheet = () => { const el = document.getElementById(sheetId); if (el) el.hidden = false; };
const closeSheet = () => { const el = document.getElementById(sheetId); if (el) el.hidden = true; };

export function Headline({ answer }: { answer: HealthAnswer }) {
  return (
    <button type="button" class="verdict" aria-haspopup="dialog" onClick={openSheet}>
      <span class="verdicttext">
        <strong class={tone[answer.verdict]}>{answer.headline}</strong>
        <span class="muted">{countLine(answer.counts)}</span>
      </span>
      <span class="verdictmore" aria-hidden="true">›</span>
    </button>
  );
}

function CheckRow({ c, open, toggle, canChange, fix }: { c: HealthCheck; open: boolean; toggle: () => void; canChange: boolean; fix: FixRunner }) {
  const [busy, setBusy] = useState(false);
  const todo = c.fix && fix(c);
  const look = !!todo && todo.changes && !canChange;
  return (
    <li>
      <button type="button" class="checkrow" aria-expanded={open} onClick={toggle}>
        <span class={'checkmark ' + (c.state === 'note' ? 'muted' : c.state)} aria-hidden="true">{marks[c.state]}</span>
        <span class="checklabel">{c.label}<span class="sr">: {said[c.state]}</span></span>
        <span class="checkvalue muted">{c.value}</span>
        <span class={'checkchev' + (open ? ' on' : '')} aria-hidden="true">›</span>
      </button>
      {open && (
        <div class="checkmore">
          {c.why.map((line) => <p key={line}>{line}</p>)}
          {!c.why.length && <p>{c.state === 'ok' ? 'Nothing to do.' : c.value}</p>}
          {look && <p class="muted">This device can only look.</p>}
          {c.fix && todo && !look && (
            <button type="button" class="primary small" disabled={busy} onClick={async () => { setBusy(true); try { await todo.run(); } finally { setBusy(false); } }}>
              {busy ? 'Working…' : todo.label || c.fix.label}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function Drawer({ answer, canChange, fix }: { answer: HealthAnswer; canChange: boolean; fix: FixRunner }) {
  const [open, setOpen] = useState('');
  return (
    <Sheet id={sheetId} titleId="healthTitle" onClose={() => setOpen('')}>
      <div class="healthhead">
        <div><h2 id="healthTitle">Status</h2><p class="muted" aria-live="polite">{countLine(answer.counts)}</p></div>
        <button type="button" class="btn" onClick={closeSheet}>Close</button>
      </div>
      <ul class="checks">
        {answer.checks.map((c) => <CheckRow key={c.id} c={c} open={open === c.id} toggle={() => setOpen(open === c.id ? '' : c.id)} canChange={canChange} fix={fix} />)}
      </ul>
    </Sheet>
  );
}

/** Draws the headline in el and its drawer in box; nothing while there is no answer. */
export function mountVerdict(el: HTMLElement, box: HTMLElement, { answer, canChange, fix }: VerdictProps) {
  el.hidden = !answer;
  render(answer ? <Headline answer={answer} /> : null, el);
  render(answer ? <Drawer answer={answer} canChange={canChange} fix={fix} /> : null, box);
}
/** Closes the drawer, for a fix that goes to another screen. */
export const closeHealth = closeSheet;
