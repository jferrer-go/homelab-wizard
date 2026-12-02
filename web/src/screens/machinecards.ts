// This machine on Home: storage, memory and processor (and power, with a battery), from what the homelab measures. The
// processor is a share of the whole machine: docker stats and internal/usage count a percent of one core, so each
// figure is divided by the cores the computer says it has.
import type { HealthAnswer } from '../status/Verdict';
import { type Bar, mountMachine } from '../status/MachineCards';
import { share, type Span } from '../status/Plot';
import type { MachineFacts } from '../status/Tiles';
import { parseMem } from '../status/memory';
import { ago, bytes, dayText } from '../format';
import { $, go } from '../core';

export interface MachineContext {
  health: HealthAnswer;
  facts: MachineFacts | null;
  stats: docker.Stat[];
  storage: storage.Record | null;
  catalog: api.Catalog | null;
  check: (id: string) => void;
  paused: boolean;
  onPause: (paused: boolean) => Promise<void>;
}

/** A sample comes every 5 minutes; asked again no sooner. */
const every = 5 * 60000;
let day: usage.History | null = null, week: usage.History | null = null, readAt = 0;
/** What the nightly backup measured. Of the photos only the sum is kept, never whose. */
let photos = 0, spaces: storage.Space[] = [], free: diskspace.Sample[] = [];

/** Reads the last day and week again when due; true when there is something new to draw. */
export async function readMachine(): Promise<boolean> {
  if (Date.now() - readAt < every) return false;
  readAt = Date.now();
  const [d, w, kept] = await Promise.all([go().UsageHistory(1).catch(() => null), go().UsageHistory(7).catch(() => null),
    go().Storage().catch(() => null)]);
  if (kept) { photos = (kept.photos || []).reduce((n, p) => n + p.bytes, 0); spaces = kept.spaces || []; free = kept.free || []; }
  day = d || day; week = w || week;
  return true;
}

const span = (h: usage.History | null, cores: number): Span | null => h && { at: h.at || [], cpu: (h.cpu || []).map((v) => v / cores), mem: h.mem || [] };

/** The containers' use together, by service name; null with nothing recorded of them. */
export function useOf(ids: string[], cores: number): { day: Span | null; week: Span | null } {
  const of = (h: usage.History | null): Span | null => {
    const got = ids.map((id) => h?.apps?.[id]).filter((s): s is usage.Series => !!s);
    if (!h || !got.length) return null;
    const sum = (k: 'cpu' | 'mem', by: number) => h.at.map((_, i) => got.reduce((n, s) => n + (s[k][i] || 0), 0) / by);
    return { at: h.at, cpu: sum('cpu', cores), mem: sum('mem', 1) };
  };
  return { day: of(day), week: of(week) };
}

/** "Grew 4.1 GB since the night before, 20 GB in a week"; nothing under 100 MB, or with no night to compare. */
export function grew(s: { day?: number | null; week?: number | null }): string {
  const part = (n: number | null | undefined, when: string) => (n && Math.abs(n) >= 1e8 ? `${n > 0 ? '+' : '−'}${bytes(Math.abs(n))} ${when}` : '');
  return [part(s.day, 'since the night before'), part(s.week, 'in a week')].filter(Boolean).join(', ');
}

/** What the free space by day says: how fast it goes and when it would be gone, once there is a week to tell from. */
export function fillingText(list: { day: string; free: number }[]): string {
  const at = (d: string) => Date.parse(`${d}T12:00:00Z`) / 86400e3;
  const last = list[list.length - 1], recent = list.filter((s) => at(last.day) - at(s.day) <= 21);
  const days = at(last.day) - at(recent[0].day), gone = recent[0].free - last.free;
  const so = gone > 0 ? `${bytes(gone)} less free than ${days === 1 ? 'a day' : `${days} days`} before.` : 'Not filling up.';
  if (gone <= 0) return so;
  if (recent.length < 4 || days < 6) return `${so} When it would be full shows after a week of days.`;
  const left = last.free / (gone / days);
  return `${so} At that rate it is full in about ${left < 60 ? `${Math.max(1, Math.round(left))} days` : left < 730 ? `${Math.round(left / 30.4)} months` : `${Math.round(left / 365)} years`}.`;
}

export function drawMachine(ctx: MachineContext | null) {
  $('status').classList.toggle('newmachine', !!ctx?.facts);
  if (!ctx?.facts) { mountMachine($('statusMachines'), null); return; }
  const { facts: f, stats, health } = ctx, cores = f.cores || 1;
  const name = (id: string) => ctx.catalog?.apps.find((a) => a.id === id)?.name || id.charAt(0).toUpperCase() + id.slice(1);
  const bars = (value: (s: docker.Stat) => number, text: (n: number) => string): Bar[] => {
    const by = new Map<string, number>();
    for (const s of stats) by.set(name(s.name), (by.get(name(s.name)) || 0) + value(s));
    return [...by].map(([n, v]) => ({ name: n, value: v, text: text(v) })).filter((b) => b.value > 0).sort((a, b) => b.value - a.value);
  };
  const cpuBars = bars((s) => s.cpu / cores, share), memBars = bars((s) => parseMem(s.mem), bytes);
  const sum = (b: Bar[]) => b.reduce((n, x) => n + x.value, 0);
  const power = health.checks.find((c) => c.id === 'power');
  const backups = health.checks.find((c) => ['restore-tested', 'offsite', 'backups'].includes(c.id) && (c.state === 'warn' || c.state === 'bad'));
  mountMachine($('statusMachines'), {
    disk: f.total ? { free: f.free, total: f.total, low: f.low } : null,
    photos, spaces: spaces.map((s) => ({ name: s.name, value: s.bytes, text: (s.partial ? 'over ' : '') + bytes(s.bytes), sub: grew(s) })),
    free: free.map((s) => s.free), freeSince: free.length ? dayText(new Date(`${free[0].day}T12:00:00`), { day: 'numeric', month: 'short' }) : '', filling: free.length > 1 ? fillingText(free) : '',
    space: (ctx.storage?.apps || []).filter((a) => a.bytes > 0).sort((a, b) => b.bytes - a.bytes).map((a) => ({ name: name(a.app), value: a.bytes, text: bytes(a.bytes) })),
    spaceWhen: ago(ctx.storage?.when), memory: f.memory, memUsed: stats.length ? sum(memBars) : null, memBars,
    cores: f.cores, cpu: stats.length ? sum(cpuBars) : null, cpuBars, day: span(day, cores), week: span(week, cores),
    power: power && { text: power.value, warn: power.state !== 'ok', why: power.why }, backups: backups && { id: backups.id }, check: ctx.check, paused: ctx.paused, onPause: ctx.onPause,
  });
}
