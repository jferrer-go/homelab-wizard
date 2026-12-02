// What the Status list's buttons do (status/Verdict.tsx): say what will happen, do it, then read the homelab again to
// see whether it did. The command's own word is never the proof: only what Status, the pages and the restore test's
// record say afterwards is.
import type { Flow, HealthAnswer, HealthCheck } from '../status/Verdict';
import { inTurn } from '../job/queue';
import { errorText, go } from '../core';

/** How long an app gets to come back before the check gives up, and how often it looks. */
const patience = 90000, every = 3000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const list = (names: string[]) => (names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

export interface FixContext {
  status: api.Status;
  catalog: api.Catalog | null;
}

const named = (ctx: FixContext, id: string): api.AppStatus =>
  ctx.status.apps.find((a) => a.id === id) || ({ id, name: ctx.catalog?.apps.find((a) => a.id === id)?.name || id, state: 'missing' } as api.AppStatus);

/** The running apps that need one of these (depends_on), these left out: what stopping them is felt by. */
export function needing(ctx: FixContext, ids: string[]): string[] {
  const running = new Set(ctx.status.apps.filter((a) => a.state === 'running').map((a) => a.id));
  return (ctx.catalog?.apps || []).filter((a) => running.has(a.id) && !ids.includes(a.id) && (a.dependsOn || []).some((d) => ids.includes(d))).map((a) => a.name);
}

/** The lines the homelab's own history has for this, kept since the flow began; none when it can't be read. */
async function recorded(since: number | null, ids: string[]): Promise<string | undefined> {
  if (since === null) return undefined;
  try {
    const entries = (await go().History('', '', 0)) || [];
    const texts = entries.filter((e) => e.id > since && !!e.app && ids.includes(e.app)).map((e) => e.text).reverse();
    return texts.length ? 'Recorded: ' + texts.join(', ') : undefined;
  } catch { return undefined; }
}
/** The newest line in the history, to tell this flow's from the ones before it (the two clocks may differ). Null when
 * it can't be read: then nothing is claimed to be recorded. */
async function newest(): Promise<number | null> {
  try { return Math.max(0, ...((await go().History('', '', 0)) || []).map((e) => e.id)); } catch { return null; }
}

/** Runs one command after another, and gives the first error instead of throwing it: the check that follows decides. */
async function act(title: string, jobs: [string, string][]): Promise<string> {
  let failed = '';
  await inTurn(title, async () => {
    for (const [id, action] of jobs) {
      try { await go().AppAction(id, action); } catch (e) { failed = failed || errorText(e); }
    }
  });
  return failed;
}

/** Reads Status until good says every app is as it should be, or patience runs out. */
async function until(ids: string[], good: (a: api.AppStatus | undefined) => boolean): Promise<{ bad: string[]; status: api.Status | null }> {
  const end = Date.now() + patience;
  let bad = ids, status: api.Status | null = null;
  for (;;) {
    try {
      status = await go().Status();
      bad = ids.filter((id) => !good(status!.apps.find((a) => a.id === id)));
    } catch { status = null; bad = ids; }
    if (!bad.length || Date.now() >= end) return { bad, status };
    await wait(every);
  }
}

/** Which of these the verdict, read fresh, still calls down; null when it can't be read. */
async function stillDown(ids: string[]): Promise<string[] | null> {
  try {
    const v: HealthAnswer = await (go() as any).Verdict();
    return ids.filter((id) => v.checks.some((c) => c.id === 'apps' && c.apps?.includes(id)));
  } catch { return null; }
}

const well = (a?: api.AppStatus) => !!a && a.state === 'running' && !['unhealthy', 'restarting', 'starting'].includes(a.health || '');

/** Starts or restarts apps and waits for them to run again. */
function bringBack(ctx: FixContext, ids: string[]): Flow {
  const apps = ids.map((id) => named(ctx, id));
  const names = list(apps.map((a) => a.name));
  const others = needing(ctx, ids), one = apps.length === 1;
  return {
    preview: [`Restarts ${names}.`, `${one ? 'Its' : 'Their'} data stays.`, ...(others.length ? [`${list(others)} may stop working for a minute.`] : [])],
    cta: `Restart ${one ? names : apps.length + ' apps'}`,
    steps: [`Restarting ${names}`, `Checking ${one ? 'it' : 'them'}`],
    run: async (step) => {
      const mark = await newest();
      const failed = await act(`Restarting ${names}`, apps.map((a) => [a.id, a.state === 'missing' ? 'start' : 'restart']));
      step(1);
      // Running again counts only if it did start again: the container's own start time moved.
      const { bad, status } = await until(ids, (a) => well(a) && a!.since !== apps.find((x) => x.id === a!.id)!.since);
      // And the verdict, read again, no longer names it.
      const still = bad.length ? [] : await stillDown(ids);
      const wrong = [...bad, ...(still || [])];
      return {
        ok: !wrong.length && !!still,
        result: apps.map((a) => (bad.includes(a.id) ? `${a.name} isn't running well yet` : still?.includes(a.id) ? `${a.name} runs but isn't well` : `${a.name} is running`))
          .concat(wrong.length && failed ? [failed] : [], status && still ? [] : ["The homelab couldn't be read again"]),
        recorded: await recorded(mark, ids),
      };
    },
  };
}

/** Stops the copies another stack already runs. Nothing is uninstalled, and Undo starts them again. */
function stopCopies(ctx: FixContext, ids: string[]): Flow {
  const apps = ids.map((id) => named(ctx, id));
  const names = list(apps.map((a) => a.name));
  const stacks = [...new Set(apps.map((a) => a.coveredBy).filter((s): s is string => !!s))];
  const others = needing(ctx, ids), one = apps.length === 1;
  return {
    preview: [`Stops ${names}.`, 'Nothing is uninstalled, and the data stays.', ...stacks.map((s) => `${s} is not touched.`), ...(others.length ? [`${list(others)} ${others.length === 1 ? 'needs' : 'need'} ${one ? 'it' : 'them'} and may stop working.`] : [])],
    cta: `Stop ${one ? names : apps.length + ' apps'}`,
    steps: [`Stopping ${names}`, stacks.length ? `Checking ${list(stacks)}` : 'Checking'],
    run: async (step) => {
      const mark = await newest();
      const failed = await act(`Stopping ${names}`, ids.map((id) => [id, 'stop']));
      step(1);
      const { bad, status } = await until(ids, (a) => !a || a.state === 'stopped' || a.state === 'missing');
      let ok = !bad.length;
      const result = apps.map((a) => `${a.name} ${bad.includes(a.id) ? 'is still running' : 'is stopped'}`);
      for (const name of stacks) {
        const all = (status?.outside?.find((v) => v.name === name)?.containers || []).filter((c) => c.state !== 'kept stopped');
        const up = all.filter((c) => c.state === 'running').length;
        if (!all.length || up < all.length) ok = false;
        result.push(all.length ? `${name}: ${up} of ${all.length} running` : `${name} couldn't be checked`);
      }
      if (!ok && failed) result.push(failed);
      return {
        ok, result, recorded: await recorded(mark, ids),
        // Undo starts what did stop, and is checked the same way.
        undo: bad.length < ids.length ? bringUp(ctx, ids.filter((id) => !bad.includes(id))) : undefined,
      };
    },
  };
}

/** Undo of a stop: starts the apps again and looks. */
function bringUp(ctx: FixContext, ids: string[]): Flow {
  const names = list(ids.map((id) => named(ctx, id).name));
  return {
    preview: [], cta: 'Undo', steps: [`Starting ${names}`, 'Checking'],
    run: async (step) => {
      const mark = await newest();
      const failed = await act(`Starting ${names}`, ids.map((id) => [id, 'start']));
      step(1);
      const { bad } = await until(ids, well);
      return {
        ok: !bad.length, result: ids.map((id) => `${named(ctx, id).name} ${bad.includes(id) ? "isn't running well yet" : 'is running'}`).concat(bad.length && failed ? [failed] : []),
        recorded: await recorded(mark, ids),
      };
    },
  };
}

/** Stops one app, saying first which running apps need it; Undo starts it again. */
export const stopOne = (ctx: FixContext, id: string): Flow => stopCopies(ctx, [id]);

/** Starts a stopped app again, saying so first (Activity). */
export function startAgain(ctx: FixContext, id: string): Flow {
  const name = named(ctx, id).name;
  return { ...bringUp(ctx, [id]), preview: [`Starts ${name} again.`], cta: `Start ${name}` };
}

/** Restores a few files from a backup and compares them (homelab restore-test --auto). The record it leaves is the proof. */
function testRestore(): Flow {
  return {
    preview: ['Restores up to 12 files from one backup into a scratch folder.', 'Compares them with the originals.', 'Deletes the scratch copy if they match.', 'Your apps and files are not changed.'],
    cta: 'Start',
    steps: ['Restoring and comparing (a few minutes)', 'Reading the result'],
    run: async (step) => {
      const runs = async () => (await go().Backups()).restoreTest?.history || [];
      let before = '';
      try { before = (await runs()).slice(-1)[0]?.when || ''; } catch { return { ok: false, result: ["The backups couldn't be read, so no test was started"] }; }
      let failed = '';
      await inTurn('Testing a restore', async () => { try { await go().Homelab('restore-test', '', false); } catch (e) { failed = errorText(e); } });
      step(1);
      try {
        const last = (await runs()).slice(-1)[0];
        if (last && last.when !== before) return { ok: last.passed, result: [...(last.job ? [last.job] : []), last.summary], recorded: 'Recorded in Backups' };
      } catch { /* said below */ }
      return { ok: false, result: [failed || 'The test left no result, so it does not count'] };
    },
  };
}

/** The flow a check's button runs, or null when it has none here. */
export function flowFor(c: HealthCheck, ctx: FixContext): Flow | null {
  switch (c.fix?.target) {
    case 'restart-apps': return c.apps?.length ? bringBack(ctx, c.apps) : null;
    case 'stop-duplicates': return c.apps?.length ? stopCopies(ctx, c.apps) : null;
    case 'restore-test': return testRestore();
  }
  return null;
}
