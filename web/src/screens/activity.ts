// Activity on Home: what was done (internal/history), the alerts sent and the restore tests, newest first. Everything in
// it was recorded by the homelab with its time; nothing is made up from what is true now.
import { mountActivity, type Happening } from '../status/Activity';
import { startAgain } from './fixes';
import { $, errorText, go, notOnPhone } from '../core';

/** How many lines History gives at a time (internal/history's default). */
const perPage = 100;
let done: history.Entry[] = [], alerts: history.Alert[] = [], tests: backup.RestoreRun[] = [];
let last = 0, problem = '', readAt = 0, read = false;

export interface ActivityContext {
  status: api.Status | null;
  catalog: api.Catalog | null;
  canChange: boolean;
  open: (id: string) => void;
}

/** What was done, with the nightly update's apps as one line. */
function doneLines(ctx: ActivityContext): Happening[] {
  const out: Happening[] = [];
  const name = (id: string) => ctx.catalog?.apps.find((a) => a.id === id)?.name || id;
  for (let i = 0; i < done.length; i++) {
    const e = done[i], night = e.who === 'the nightly update' && e.kind === 'update';
    let n = i;
    while (night && n + 1 < done.length && done[n + 1].who === e.who && done[n + 1].kind === 'update' && Date.parse(e.at) - Date.parse(done[n + 1].at) < 6 * 3600e3) n++;
    if (n > i) {
      const group = done.slice(i, n + 1);
      out.push({ key: 'done:' + e.id, at: e.at, text: `Updated ${group.length} apps`, lines: ['By the nightly update.', ...group.map((g) => g.text)] });
      i = n;
      continue;
    }
    // Only the newest line about an app can be taken back, and only while the app is still as that line left it.
    const a = ctx.status?.apps.find((x) => x.id === e.app);
    const newest = !done.slice(0, i).some((x) => x.app === e.app && ['start', 'stop', 'restart', 'update', 'remove'].includes(x.kind));
    out.push({
      key: 'done:' + e.id, at: e.at, text: e.text, lines: [`By ${e.who}.`], app: e.app && a ? { id: e.app, name: name(e.app) } : undefined,
      again: e.kind === 'stop' && e.app && a?.state === 'stopped' && newest && ctx.status ? startAgain({ status: ctx.status, catalog: ctx.catalog }, e.app) : undefined,
    });
  }
  return out;
}

const alertLines = (): Happening[] => alerts.map((a) => ({ key: 'alert:' + a.id, at: a.at, text: a.title, lines: (a.body || '').split('\n').filter((l) => l.trim()).slice(0, 8).concat(a.clearedAt ? ['It cleared by itself or was fixed.'] : []) }));
const testLines = (): Happening[] => tests.map((t) => ({ key: 'test:' + t.when, at: t.when, text: t.passed ? 'Restore test passed' : 'Restore test failed', lines: [...(t.job ? [t.job] : []), t.summary] }));

export function drawActivity(ctx: ActivityContext) {
  const more = last === perPage;
  // With older lines still to read, an alert from before the oldest line read waits for them: no gap in the list.
  const from = more && done.length ? Date.parse(done[done.length - 1].at) : 0;
  const list = read ? [...doneLines(ctx), ...alertLines(), ...testLines()].filter((h) => Date.parse(h.at) >= from).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : null;
  mountActivity($('statusActivity'), {
    list, problem, more, open: ctx.open, canChange: ctx.canChange,
    older: async () => {
      try {
        const next = (await go().History('', '', done[done.length - 1].id)) || [];
        last = next.length;
        done = done.concat(next);
      } catch (e) { problem = errorText(e); }
      drawActivity(ctx);
    },
  });
}

/** Hides Activity (the setting is off). */
export function noActivity() { read = false; problem = ''; readAt = 0; mountActivity($('statusActivity'), { list: null, more: false, older: async () => {}, open: () => {}, canChange: false }); }

/** Reads it again, at most every 30 seconds unless now. */
export async function readActivity(ctx: () => ActivityContext, now = false) {
  if (now || Date.now() - readAt >= 30000) {
    readAt = Date.now();
    const soft = <T,>(p: Promise<T>, none: T) => p.catch(() => none);
    try {
      const [h, a, b] = await Promise.all([go().History('', '', 0), soft(go().AlertLog(), [] as history.Alert[]), soft(go().Backups(), null as any)]);
      // Read again, the newest page replaces only what it covers: the older pages opened stay.
      const fresh = h || [], oldest = fresh.length ? fresh[fresh.length - 1].id : 0;
      if (!done.length || done.length <= perPage || fresh.length < perPage) last = fresh.length;
      done = fresh.length === perPage ? fresh.concat(done.filter((e) => e.id < oldest)) : fresh;
      alerts = a || []; tests = b?.restoreTest?.history || [];
      problem = ''; read = true;
    } catch (e) {
      // A wall screen or a member's device isn't shown it: no section at all.
      read = false; problem = notOnPhone(e) || /wall screen/.test(errorText(e)) ? '' : "Activity couldn't be read.";
    }
  }
  drawActivity(ctx());
}
