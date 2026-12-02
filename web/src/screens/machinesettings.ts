// The web page's Settings › General, where Home opens with the verdict: read-only facts, each from what the homelab
// already reads. What can't be read has no row. A watched group's switch turns its checks and
// alerts on or off, never its containers.
import type { HealthAnswer } from '../status/Verdict';
import { type Fact, type FactSection } from '../settings/MachineSettings';
import { ago, never } from '../format';

export interface MoreItem { label: string; value?: string; does: string; open: () => void }
export const moreSection = (more: MoreItem[]): FactSection => ({ id: 'factMore', title: 'More', facts: more.map((m) => ({ label: m.label, value: m.value || '›', open: m.open, does: m.does })) });

export interface MachineSettingsContext {
  health: HealthAnswer;
  status: api.Status | null;
  groups: { label: string; count: number }[];
  version?: string;
  /** The TZ setting, or undefined where Settings can't be read (a connection without https). */
  zone?: string;
  backups?: backup.Overview;
  jobs?: duplicati.Job[];
  openZone: () => void;
  /** The pages and actions the side menu had. */
  more: MoreItem[];
  /** Turns a watched group on or off; none on a device that only looks. */
  watch?: (project: string, on: boolean) => Promise<boolean>;
}

const many = (n: number, one: string, more = one + 's') => `${n} ${n === 1 ? one : more}`;
const soon = (t: string) => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export function machineSections(c: MachineSettingsContext): FactSection[] {
  const fact = (label: string, value?: string | false, open?: () => void): Fact[] => (value ? [{ label, value, open }] : []);
  const check = (id: string) => c.health.checks.find((x) => x.id === id);
  const jobs = c.jobs || [], next = jobs.map((j) => j.nextRun).filter((t) => !never(t)).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const versions = jobs.map((j) => j.versions || 0).filter(Boolean);
  const least = Math.min(...versions), most = Math.max(...versions);
  const test = [c.backups?.restoreTest?.lastTest, c.backups?.restoreTest?.lastKopiaTest].filter((t): t is string => !never(t)).sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const offsite = check('offsite');
  const watched = (label: string, project: string, on: boolean, value: string): Fact => (c.watch
    ? { label, value, sub: on ? `${value}. Off stops its checks and alerts, not its apps.` : `${value}. No checks or alerts.`, toggle: { on, set: (to) => c.watch!(project, to) } }
    : { label, value });
  return [
    { id: 'factMachine', title: 'This machine', facts: [
      ...fact('Address', location.host), ...fact('Time zone', c.zone, c.openZone), ...fact('Version', c.version),
    ] },
    { id: 'factBackups', title: 'Backups', facts: [
      ...fact('Last backup', c.backups && ago(c.backups.lastRun)),
      ...fact('Next Duplicati run', next && soon(next)),
      ...fact('Versions kept', versions.length > 0 && (least === most ? String(most) : `${least} to ${most}, by job`)),
      ...fact('Offsite copy', offsite?.value),
      ...fact('Last restore test', c.backups && (test ? ago(test) : 'Never')),
    ] },
    { id: 'factGroups', title: 'App groups', facts: c.groups.map((g) => ({ label: g.label, value: many(g.count, 'app') })) },
    { id: 'factWatched', title: 'Watched only', facts: [
      ...(c.status?.outside || []).map((v) => watched(v.name, v.project, true, many(v.containers.length, 'container'))),
      ...(c.status?.outsideOff || []).map((v) => watched(v.name, v.project, false, `Off since ${soon(v.since)}`)),
    ] },
    moreSection(c.more),
  ];
}
