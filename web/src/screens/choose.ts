// Choose apps: the catalog, the picks, the plan, the install, and wiring
// the apps together.
import { catalogProblem, mountBundles, mountGroups, mountInputs, mountPlan, mountStarters, sameJob, suggested } from '../choose/Choose';
import { questions } from '../choose/questions';
import { appNote, systemOf } from '../differs';
import { mountJobApps } from '../job/Apps';
import { mountCategories, mountStarted, mountWiring, type WireLink } from '../choose/Started';
import { loadStatus, pageOpener, pickStatusPart, statusById, statusData } from './status';
import { hostOS } from './setup';
import { settingLabel, settingsData, showSettings } from './settings';
import { cliProgress, startJob } from '../jobs';
import { inTurn, waitWords } from '../job/queue';
import { $, go, minute, onPhone, osName, settingList, showError } from '../core';
import { mountCustomSheet, mountStore } from '../choose/InstallSheet';
import type { Crumb } from '../parts/Crumbs';
import { goBack, navigate } from '../app';
import { icons as appIcons } from '../status/appIcons';

// Choose apps
export let catalog: api.Catalog | null = null;
let placed = false;
function place() {
  if (placed) return;
  placed = true;
  mountCustomSheet($('customSheetBox'), () => { $('customSheet').hidden = true; });
  const plan = document.querySelector('#choose aside.plan');
  if (plan) { plan.classList.remove('card'); $('storePlan').appendChild(plan); }
  const form = document.querySelector('#customCard .customForm');
  if (form) $('customBody').appendChild(form);
}
/** Install: the app's page (or a set's) on Status, its plan beside it. */
export function openInstall(ids: string[], about?: { app?: string; set?: string }) {
  const key = about?.set ? 'set:' + about.set : about?.app || ids[0];
  if (!key) return;
  navigate('status');
  pickStatusPart('add:' + key);
}
let shown = '';
/** Draws the page of an app or a set to add (key: its ID, or set:ID), picking its apps for the plan when it's new. */
// An app's note and the subscriptions the apps replace, read once each for its page.
const guides: Record<string, docs.Guide> = {};
const guideAsked = new Set<string>();
let offerRows: savings.Offer[] | undefined;
let offersAsked = false;
let lastStore: [string, Crumb[]] | null = null;
function redrawStore(key: string) { if (lastStore && lastStore[0] === key && shown === key) showStore(...lastStore); }
function askGuide(key: string) {
  // The web page asks only what the computer serves it: no guide there, the page as it was.
  if (!guideAsked.has(key) && !onPhone()) {
    guideAsked.add(key);
    Promise.resolve((go() as any).AppGuide?.(key)).then((g: docs.Guide | null) => { guides[key] = g || {}; redrawStore(key); }, () => { guides[key] = {}; });
  }
  if (!offersAsked) {
    offersAsked = true;
    Promise.resolve((go() as any).SavingsRows?.()).then((o: savings.Offer[] | null) => { offerRows = o || []; redrawStore(key); }, () => { offerRows = []; });
  }
}

export function showStore(key: string, trail: Crumb[]) {
  place();
  lastStore = [key, trail];
  const set = key.startsWith('set:') ? catalog?.presets.find((p) => p.id === key.slice(4)) : undefined;
  const app = set ? undefined : catalog?.apps.find((a) => a.id === key);
  if (!catalog || (!set && !app)) { mountStore($('storeHead'), $('storeFacts'), $('storeNotes'), null); return; }
  if (key !== shown && !installing) {
    shown = key;
    selected.clear();
    (set ? set.apps : [app!.id]).forEach((id) => selected.add(id));
    clearInstall();
    renderApps();
    replan();
  }
  const notes = app ? [
    appNote(app.id, systemOf(osName, hostOS)),
    ...sameJob(app, { catalog, status: statusById }).map(([o, why]) => `You already run ${o.name}: ${why}`),
    ...suggested(app, { catalog, status: statusById }).map(([o, why]) => `Goes with ${o.name}, which you run: ${why}`),
  ].filter(Boolean) as string[] : [];
  if (app) askGuide(app.id);
  mountStore($('storeHead'), $('storeFacts'), $('storeNotes'), {
    app, set, catalog, icons: appIcons, notes, trail,
    guide: app ? guides[app.id] : undefined, offers: offerRows,
    openURL: (url) => { Promise.resolve(go().Open(url)).catch(showError); },
    here: set ? set.apps.filter((id) => ['running', 'stopped'].includes(statusById[id]?.state || '')) : [],
    open: (id) => (statusById[id] && statusById[id].state !== 'missing' ? pageOpener.open(id) : pickStatusPart('add:' + id)),
  });
}
/** Leaving the page: what it picked goes, unless it's installing. */
export function leaveStore() {
  if (!shown || installing) return;
  shown = '';
  selected.clear();
  clearInstall();
  renderApps();
  replan();
}
function closeInstall() { clearInstall(); goBack() || pickStatusPart('overview'); }
/** Add your own app, in its sheet; once added, its page with the plan. */
export function openCustom() { place(); $('customSheet').hidden = false; }
export const selected = new Set<string>();
const settings: Record<string, string> = {}; // form values, sent with every plan and install
const appName = (id) => (catalog.apps.find((a) => a.id === id) || { name: id }).name;

export async function loadCatalog() {
  try {
    catalog = await go().Catalog();
  } catch (e) {
    catalogProblem($('groups'), String(e));
    return;
  }
  statusData.fresh(minute); // which apps run, for the ticks (drawStatus)
  fillCategories();
  // The starter picks come first; the full list waits behind Add more.
  const starters = catalog.presets.filter((p) => p.starter);
  $('starterBox').hidden = !starters.length;
  if (!starters.length) $('more').open = true;
  renderApps();
}

$('search').oninput = (e) => {
  query = e.target.value.trim().toLowerCase();
  if (query) $('more').open = true;
  // While searching, the matches come first: the starters and presets wait.
  $('choose').classList.toggle('searching', !!query);
  renderApps();
};

// Add your own app: checked in Go, written by homelab custom add, then
// ticked so the plan shows what installing it does.
function fillCategories() {
  mountCategories($('cCategory'), catalog.categories);
  $('cCategory').value = 'documents';
}

$('cAdd').onclick = async () => {
  const log = $('cLog');
  const spec = {
    id: '', // the Go side makes it from the name
    name: $('cName').value.trim(),
    image: $('cImage').value.trim(),
    port: Number($('cPort').value) || 0,
    category: $('cCategory').value,
    description: $('cDesc').value.trim(),
    volumes: $('cVolumes').value.split(',').map((v) => v.trim()).filter(Boolean),
    env: {},
  };
  log.hidden = false;
  log.textContent = '';
  $('cAdd').disabled = true;
  let off: any = null;
  try {
    const before = new Set(catalog.apps.map((a) => a.id));
    catalog = await inTurn(`Adding ${spec.name || 'your app'}`, () => {
      off = window.runtime.EventsOn('cli:log', (line) => { log.textContent += line + '\n'; });
      return go().AddCustom(spec).finally(() => { if (typeof off === 'function') off(); off = null; });
    }, (behind) => { log.textContent = `${waitWords(behind)}…\n`; });
    const added = catalog.apps.find((a) => !before.has(a.id));
    renderApps();
    if (added) { $('customSheet').hidden = true; openInstall([added.id]); }
    for (const id of ['cName', 'cImage', 'cPort', 'cDesc', 'cVolumes']) $(id).value = '';
    log.hidden = true; // added and ticked: the log has done its job
  } catch (e) {
    showError(e);
  } finally {
    if (typeof off === 'function') off();
    $('cAdd').disabled = false;
  }
};

// The search, lower case.
let query = '';

// A pick (a starter or a bundle) ticks all of its apps, or unticks them
// when all are ticked; a stack's own preset is the same as ticking its app.
function togglePreset(p: api.Preset) {
  const on = p.apps.every((id) => selected.has(id));
  p.apps.forEach((id) => (on ? selected.delete(id) : selected.add(id)));
  renderApps();
  replan();
}

// What the last plan brings in for what was picked (a tunnel, a database): app id → the app that needs it.
let neededBy: Record<string, string> = {};

export function renderApps() {
  const picks = { selected, status: statusById, toggle: togglePreset };
  mountStarters($('starters'), { ...picks, presets: catalog.presets.filter((p) => p.starter) });
  mountBundles($('presets'), { ...picks, presets: catalog.presets.filter((p) => !p.starter && !p.id.startsWith('stack:')) });
  mountGroups($('groups'), {
    catalog, status: statusById, selected, query, needed: neededBy,
    tick: (id, on) => { if (on) selected.add(id); else selected.delete(id); renderApps(); replan(); },
    open: (url) => go().Open(url),
    settings: (keys) => showSettings(keys),
    note: (id) => appNote(id, systemOf(osName, hostOS)),
  });
}

let planSeq = 0;
let replanTimer = 0;
/** Takes the last install's bar, rows, details, and links away (Close, or a new choice). */
function clearInstall() {
  $('installProgress').hidden = true;
  mountJobApps($('installApps'), []);
  mountStarted($('started'), null);
  mountWiring($('wiring'), null);
  $('installLog').textContent = '';
  $('installDetails').hidden = true;
}

export function replan() { clearTimeout(replanTimer); replanTimer = setTimeout(doPlan, 250); }
const filled = () => Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== ''));

async function doPlan() {
  const seq = ++planSeq;
  const tokens = [...selected];
  // A new choice after an install: its steps belonged to the last plan.
  if (tokens.length && !installing) clearInstall();
  const plan = (p: api.Plan | string | null) => mountPlan($('plan'), { plan: p, appName, reason: friendlyReason });
  if (!tokens.length) {
    plan(null);
    $('installBtn').disabled = true;
    $('wireRow').hidden = true;
    if (Object.keys(neededBy).length) { neededBy = {}; renderApps(); }
    return;
  }
  let p: api.Plan;
  try {
    p = await go().Plan(tokens, filled());
  } catch (e) {
    if (seq === planSeq) { plan(String(e)); $('installBtn').disabled = true; }
    return;
  }
  if (seq !== planSeq) return; // a newer selection is being planned
  plan(p);
  renderInputs(p);
  if (JSON.stringify(p.added || {}) !== JSON.stringify(neededBy)) { neededBy = { ...(p.added || {}) }; renderApps(); }
  // Connect the apps for me (usability task 3, item 20): only when there are two to connect, one of them new, named.
  const wireable = new Set(catalog.wireable || []);
  const picked = [...p.start, ...selected].filter((id) => wireable.has(id));
  const running = Object.values(statusById || {}).filter((a) => a.state === 'running' && wireable.has(a.id)).map((a) => a.id);
  const linked = [...new Set([...picked, ...running])];
  $('wireRow').hidden = !(picked.length && linked.length >= 2);
  const names = linked.map(appName);
  $('wireWhat').textContent = `Links ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || ''} to each other, so everything works the first time you open it.`;
  $('installBtn').disabled = !(p.ready && p.start.length);
}

// "set TAILSCALE_AUTHKEY in .env first" reads as the setting's own name.
function friendlyReason(r) {
  return r.replace(/set ([A-Z0-9_]+(?:(?:, | and | or )[A-Z0-9_]+)*) in \.env first/g, (_, keys) =>
    'fill in ' + keys.split(/, | and | or /).map(settingLabel).join(' and ') + ' below');
}

// The settings the chosen apps need, with .env's help for each.
let settingHelp: Record<string, settings.Setting> | null = null;
async function renderInputs(p: api.Plan) {
  const ids = new Set([...selected, ...p.start, ...p.skips.map((s) => s.app)]);
  const keys = [...new Set(catalog.apps.filter((a) => ids.has(a.id)).flatMap((a) => a.inputs || []))];
  // The plain questions for the chosen apps (questions.ts), after what they need.
  for (const [k, q] of Object.entries(questions)) if (q.apps.some((id) => ids.has(id)) && !keys.includes(k)) keys.push(k);
  if (keys.length && !settingHelp) {
    try { settingHelp = Object.fromEntries(settingList(await go().Settings()).map((s) => [s.key, s])); } catch { settingHelp = {}; }
  }
  mountInputs($('inputs'), { keys, meta: settingHelp || {}, values: settings, label: settingLabel, input: (k, v) => { settings[k] = v; replan(); }, open: (url) => go().Open(url) });
}

let installing = false;
$('installBtn').onclick = async () => {
  const btn = $('installBtn');
  installing = true;
  btn.disabled = true;
  btn.textContent = 'Installing…';
  mountStarted($('started'), null);
  mountWiring($('wiring'), null);
  // The plan's steps, in plain words, on the bar; each app's own row comes
  // from what Compose prints (job:app).
  const words = { env: 'Saving your settings', folders: 'Making the folders', networks: 'Getting the network ready' };
  const ilog = $('installLog');
  ilog.textContent = '';
  $('installDetails').hidden = true;
  // In its turn (job/queue.ts): the button says what it waits for meanwhile.
  await inTurn('Installing', async () => {
    btn.textContent = 'Installing…';
    startJob('install');
    const offLog = window.runtime.EventsOn('install:log', (line) => {
      $('installDetails').hidden = false;
      ilog.textContent += line + '\n';
      ilog.scrollTop = ilog.scrollHeight;
    });
    const off = window.runtime.EventsOn('progress', (ev) => {
      if (ev.error) return;
      const text = ev.name === 'start' ? `Starting ${(ev.apps || []).map(appName).join(', ')}` : words[ev.name];
      cliProgress({ n: ev.step, total: ev.steps + 1, text });
    });
    try {
      const brought = { ...neededBy };
      const started = await go().Install([...selected], filled());
      cliProgress('done');
      // What started with them, not a database (usability task 3, item 20): Gluetun, the tunnel qBittorrent goes through.
      const also = Object.entries(brought).flatMap(([id, by]) => {
        const a = catalog.apps.find((x) => x.id === id);
        return a && a.kind !== 'helper' ? [{ name: a.name, what: a.description, by: appName(by) }] : [];
      });
      mountStarted($('started'), { started, also, open: (url) => go().Open(url), close: closeInstall });
      if (!$('wireRow').hidden && $('wire').checked && started.length) await wire($('wiring'));
      selected.clear();
      // New apps: Settings has their settings, and Status (with the ticks here) changed.
      settingsData.stale();
      await loadStatus();
    } catch (e) {
      cliProgress('failed');
      showError(e);
    } finally {
      if (typeof off === 'function') off();
      if (typeof offLog === 'function') offLog();
    }
  }, (behind) => { btn.textContent = `${waitWords(behind)}…`; });
  btn.textContent = 'Install';
  installing = false;
  replan();
};

// Wiring: connect the running apps, showing each link as it finishes.
async function wire(box, run: () => Promise<WireLink[]> = () => go().Wire()) {
  const done: WireLink[] = [];
  let note = 'Connecting… this can take a minute while new apps start.';
  const fix = async (name: string, user?: string, password?: string) => {
    if (name === 'inbox-arrive') {
      try { await go().SaveSettings({ TIDY_INBOX_WHEN: 'arrive' }); } catch (e) { showError(e); return; }
      settingsData.stale();
      await wire(box);
    } else if (name === 'qbit-password') {
      try { await go().FixQbitPassword(); } catch (e) { showError(e); return; }
      await wire(box);
    } else if (name === 'seerr-signin' && user) {
      await wire(box, () => go().WireSeerr(user, password || ''));
    }
  };
  const draw = () => mountWiring(box, { links: [...done], note, fix, close: () => mountWiring(box, null) });
  draw();
  const off = window.runtime.EventsOn('link', (l) => { done.push(l); draw(); });
  try {
    const links = await run();
    note = links.length ? '' : 'Nothing to connect: none of the apps it links is running.';
    draw();
  } catch (e) {
    showError(e);
  } finally {
    if (typeof off === 'function') off();
  }
}
$('connect').onclick = () => wire($('statusWiring'));
