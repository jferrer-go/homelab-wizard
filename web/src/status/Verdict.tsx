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
export type FixRunner = (check: HealthCheck) => { run?: () => void | Promise<void>; flow?: Flow; changes: boolean; label?: string } | null;

/** An action in four parts: what will happen, the steps, what a fresh look found, and what the homelab recorded. */
export interface Flow {
  preview: string[];
  cta: string;
  steps: string[];
  /** Does it, calling step as it moves on. ok only when a fresh read says so, never because the command ended. */
  run: (step: (n: number) => void) => Promise<FlowResult>;
}
export interface FlowResult { ok: boolean; result: string[]; recorded?: string; undo?: Flow }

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

export interface Going { flow: Flow; at: 'preview' | 'run' | 'done'; step: number; done?: FlowResult }

/** A flow in its row: the preview with its one button, then the steps, then what the fresh look found. */
export function FlowPanel({ g, start, undo, close }: { g: Going; start: () => void; undo: (f: Flow) => void; close: () => void }) {
  if (g.at === 'preview') return (
    <>
      {g.flow.preview.map((l) => <p key={l}>{l}</p>)}
      <button type="button" class="primary small" onClick={start}>{g.flow.cta}</button>
    </>
  );
  if (g.at === 'run') return (
    <ol class="flowsteps" aria-live="polite">
      {g.flow.steps.map((s, i) => <li key={s} class={i > g.step ? 'muted' : ''}><span class="checkmark" aria-hidden="true">{i < g.step ? '✓' : i === g.step ? '…' : '○'}</span>{s}</li>)}
    </ol>
  );
  const d = g.done!;
  return (
    <div role="status">
      <p class={d.ok ? 'ok' : 'bad'}><span class="checkmark" aria-hidden="true">{d.ok ? '✓' : '✕'}</span> {d.ok ? 'Done and checked' : "It didn't work"}</p>
      {d.result.map((l) => <p key={l}>{l}</p>)}
      {d.recorded && <p class="muted">{d.recorded}</p>}
      <div class="flowend">
        {d.undo && <button type="button" class="btn" onClick={() => undo(d.undo!)}>Undo</button>}
        <button type="button" class="btn" onClick={close}>OK</button>
      </div>
    </div>
  );
}

function CheckRow({ c, open, toggle, canChange, fix, going, begin, start, close }: { c: HealthCheck; open: boolean; toggle: () => void; canChange: boolean; fix: FixRunner; going?: Going; begin: (f: Flow) => void; start: (f: Flow) => void; close: () => void }) {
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
      {open && going && <div class="checkmore"><FlowPanel g={going} start={() => start(going.flow)} undo={start} close={close} /></div>}
      {open && !going && (
        <div class="checkmore">
          {c.why.map((line) => <p key={line}>{line}</p>)}
          {!c.why.length && <p>{c.state === 'ok' ? 'Nothing to do.' : c.value}</p>}
          {look && <p class="muted">This device can only look.</p>}
          {c.fix && todo && !look && (
            <button type="button" class="primary small" disabled={busy} onClick={async () => { if (todo.flow) { begin(todo.flow); return; } setBusy(true); try { await todo.run?.(); } finally { setBusy(false); } }}>
              {busy ? 'Working…' : todo.label || c.fix.label}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

// How many flows run now: the list isn't read again by itself meanwhile (screens/status.ts), so a flow's row stays put.
let flowing = 0;
export const flowRunning = () => flowing > 0;
let flowEnded = () => {};
/** Called as each flow ends, to read the checks again. */
export const onFlowEnded = (f: () => void) => { flowEnded = f; };

/** Runs a flow, telling set where it is; what it throws is its result. */
export async function runFlow(flow: Flow, set: (g: Going) => void) {
  set({ flow, at: 'run', step: 0 });
  flowing++;
  let done: FlowResult;
  try { done = await flow.run((step) => set({ flow, at: 'run', step })); } catch (e) { done = { ok: false, result: [String((e as Error)?.message || e)] }; } finally { flowing--; }
  set({ flow, at: 'done', step: flow.steps.length, done });
  flowEnded();
}

let openRow = (_id: string) => {};
/** Opens the Status list at a check (the Stack's tiles go there). */
export function showCheck(id: string) { openRow(id); openSheet(); }

function Drawer({ answer, canChange, fix }: { answer: HealthAnswer; canChange: boolean; fix: FixRunner }) {
  const [open, setOpen] = useState('');
  openRow = setOpen;
  // Kept here, by check, so a flow carries on and its result stays while its row is folded or the list is closed.
  const [goings, setGoings] = useState<Record<string, Going | undefined>>({});
  const set = (id: string, g?: Going) => setGoings((all) => ({ ...all, [id]: g }));
  const start = (id: string, flow: Flow) => runFlow(flow, (g) => set(id, g));
  return (
    <Sheet id={sheetId} titleId="healthTitle" onClose={() => setOpen('')}>
      <div class="healthhead">
        <div><h2 id="healthTitle">Status</h2><p class="muted" aria-live="polite">{countLine(answer.counts)}</p></div>
        <button type="button" class="btn" onClick={closeSheet}>Close</button>
      </div>
      <ul class="checks">
        {answer.checks.map((c) => <CheckRow key={c.id} c={c} open={open === c.id} toggle={() => setOpen(open === c.id ? '' : c.id)} canChange={canChange} fix={fix}
          going={goings[c.id]} begin={(flow) => set(c.id, { flow, at: 'preview', step: 0 })} start={(flow) => void start(c.id, flow)} close={() => set(c.id)} />)}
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
