// The Stack on Home: every app as a small tile, the homelab's own and the ones it only watches. A tile's colour comes
// from the verdict's checks (internal/verdict), never worked out again here.
import type { HealthAnswer } from '../status/Verdict';
import { mountStack, sinceText, type Tile, type Way } from '../status/AppTiles';
import { startAgain, stopOne } from './fixes';
import { $, go } from '../core';

export interface StackContext {
  status: api.Status;
  catalog: api.Catalog | null;
  health: HealthAnswer;
  canChange: boolean;
  page: (id: string) => void;
  check: (id: string) => void;
}

const local = (host: string) => ['localhost', '127.0.0.1', '[::1]', '::1'].includes(host);
/** Where an address works, from the address itself; "Web address" when it doesn't say. */
export function wayTag(host: string, machine: string, away: boolean): string {
  const n = host.split('.').map(Number);
  if (local(host)) return machine;
  if (host.endsWith('.ts.net') || (n[0] === 100 && n[1] >= 64 && n[1] <= 127)) return 'Tailscale';
  if (n[0] === 10 || (n[0] === 192 && n[1] === 168) || (n[0] === 172 && n[1] >= 16 && n[1] <= 31) || host.endsWith('.local')) return 'Home network';
  return away ? 'Public' : 'Web address';
}

/** An app's addresses, the ones that work on this device first. One on the machine itself is only a link on that machine. */
export function waysOf(a: api.AppStatus, word: string, viewer = location.hostname): Way[] {
  const machine = word.charAt(0).toUpperCase() + word.slice(1);
  const urls = [a.address ? 'https://' + a.address : '', a.url || ''].filter(Boolean);
  return urls.map((url): Way | null => {
    let host: string;
    try { host = new URL(url).hostname; } catch { return null; }
    return { url, text: url.replace(/^https?:\/\//, ''), tag: wayTag(host, machine, a.reach === 'away'), here: !local(host) || local(viewer) };
  }).filter((w): w is Way => !!w).sort((x, y) => Number(y.here) - Number(x.here));
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function tilesOf(ctx: StackContext): Tile[] {
  const { status, catalog, health } = ctx;
  const failing = health.checks.filter((c) => c.state === 'bad' || c.state === 'warn');
  const about = (id: string) => failing.find((c) => c.apps?.includes(id));
  const label = (id?: string) => catalog?.categories.find((c) => c.id === id)?.label || 'Your own apps';
  const own = status.apps
    // An app another stack covers isn't part of the Stack, unless its copy runs: then it is the duplicate to see.
    .filter((a) => !a.coveredBy || a.state === 'running')
    .map((a): Tile => {
      const entry = catalog?.apps.find((x) => x.id === a.id), c = about(a.id);
      const runs = a.state === 'running' || a.state === 'elsewhere';
      const tone = c?.state === 'bad' ? 'bad' : !runs ? 'off' : c ? 'warn' : 'ok';
      return {
        key: 'app:' + a.id, id: a.id, name: a.name, group: label(entry?.category), tone,
        note: tone === 'bad' ? 'Down' : runs ? '' : 'Stopped',
        status: runs ? sinceText(a.since) : status.stopped?.[a.id] ? 'Stopped by you' : 'Not running',
        what: entry?.description || '', ways: waysOf(a, health.machine.word),
        check: c && { id: c.id, text: `${c.label}: ${c.value}` },
        // A program of the computer's own isn't started or stopped from here.
        act: a.health === 'native' || a.state === 'elsewhere' ? undefined
          : runs ? { label: 'Stop', flow: () => stopOne({ status, catalog }, a.id) } : { label: 'Start', flow: () => startAgain({ status, catalog }, a.id) },
      };
    });
  const apps = health.checks.find((c) => c.id === 'apps');
  const watched = (status.outside || []).flatMap((v) => v.containers.map((c): Tile => {
    const down = !!apps?.outside?.includes(`${v.project}/${c.service}`), kept = c.state === 'kept stopped';
    return {
      key: `outside:${v.project}/${c.service}`, name: title(c.service), group: v.name, watched: v.name, tone: down ? 'bad' : kept ? 'off' : 'ok', note: down ? 'Down' : kept ? 'Stopped' : '',
      status: down ? title(c.problem || 'Down') : kept ? 'Stopped on purpose' : c.state === 'starting' ? 'Starting' : sinceText(c.since), what: '', ways: [],
      check: down ? { id: 'apps', text: `${apps!.label}: ${apps!.value}` } : undefined,
    };
  }));
  return [...own, ...watched];
}

/** Each group of the homelab's own apps and how many it has, as the tiles count them. */
export function groupCounts(ctx: StackContext): { label: string; count: number }[] {
  const order = [...(ctx.catalog?.categories || []).map((c) => c.label), 'Your own apps'], by = new Map<string, number>();
  for (const t of tilesOf(ctx)) if (!t.watched) by.set(t.group, (by.get(t.group) || 0) + 1);
  return [...by].map(([label, count]) => ({ label, count })).sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
}

/** Draws the Stack, or takes it away (null): the old app list shows again then. */
export function drawStack(ctx: StackContext | null) {
  const tiles = ctx && tilesOf(ctx);
  $('status').classList.toggle('newhome', !!tiles);
  const order = [...(ctx?.catalog?.categories || []).map((c) => c.label), 'Your own apps'];
  const groups = [...new Set((tiles || []).filter((t) => !t.watched).map((t) => t.group))].sort((a, b) => order.indexOf(a) - order.indexOf(b)).map((g) => ({ key: g, label: g }))
    .concat([...new Set((tiles || []).filter((t) => t.watched).map((t) => t.group))].map((g) => ({ key: g, label: `${g} (watched)` })));
  mountStack($('statusStack'), {
    tiles, groups, canChange: !!ctx?.canChange, page: (id) => ctx?.page(id), check: (id) => ctx?.check(id),
    open: (url) => { void go().Open(url); },
    copy: async (text) => { if (window.runtime.ClipboardSetText) await window.runtime.ClipboardSetText(text); else await navigator.clipboard.writeText(text); },
  });
}
