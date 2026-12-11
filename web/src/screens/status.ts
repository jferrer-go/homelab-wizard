import { sendTo, targetsFor } from '../phone/send';
import { ago, bytes } from '../format';
import { drawFoot, hostData, stepsData } from './setup';
import { progress } from '../setup/Checklist';
import type { MoreItem } from './machinesettings';
import { nav } from '../history';
import { attention, mountTiles, troubled, type MachineFacts } from '../status/Tiles';
import { forgetMended, onDismiss } from '../status/dismissed';
import { machineNow, onMachine } from '../status/machine';
import { mountUndoNote } from '../status/UndoNote';
import { stoppedWords } from '../status/stopFor';
import { mountWallCard } from '../status/WallCard';
import { type AppListActions, type AppListProps, clearAppList, foldsFromComputer, listView, mountAppList, mountShowAll, onFoldsPicked, onListView, type Pending, showEveryApp, stateOf } from '../status/AppList';
import { mountCategoryPanel } from '../status/CategoryPanel';
import { mountSubscriptions, type Offer } from '../status/Subscriptions';
/** What each app replaces, at its price (docs/Savings.md), read once Subscriptions opens. */
let offers: Offer[] | null = null;
let offersAsked = false;
import { store } from '../store';
import { icons, onIcon, wantIcons } from '../status/appIcons';
import { shippedLogo } from '../parts/AppMark';
import { goToPart, mountSideDropdown, mountSideMenu, type SideItem, sideIcons } from '../parts/SideMenu';
import { mountCategoryPage } from '../status/CategoryPage';
import { keepsTabs, tabChanged } from '../tabs';
import { mountAnalytics, recordTotals, type Totals } from '../status/Analytics';
import { ReleaseNotes } from '../status/ReleaseNotes';
import { h as vnode } from 'preact';
import { mountStatusNote } from '../parts/Notes';
import { Buttons, mountSheet, mountSheets, PhoneCode, type SheetButton, type SignInGroup, type SignInRow, SignIns } from '../sheets/Sheet';
import { bgEnd, bgHide, bgProgress, bgStart, waitForBg } from '../job/Background';
import { inTurn, waitWords } from '../job/queue';
import { mountCrashNote } from '../status/CrashNote';
import { mountOutside } from '../status/Outside';
import { closeHealth, flowRunning, type HealthAnswer, type HealthCheck, mountVerdict, onFlowEnded, showCheck } from '../status/Verdict';
import { flowFor } from './fixes';
import { drawStack, groupCounts } from './apptiles';
import { mountMachinePill } from '../settings/MachineSettings';
import { drawMachine, readMachine } from './machinecards';
import { noActivity, readActivity } from './activity';
import { type History as UsageHistory, record as recordUsage } from '../status/Usage';
import { memoryByApp, parseMem } from '../status/memory';
import { fitMenu } from '../parts/place';
import { generalChanged, settingLabel, showSettings, showSettingsPage } from './settings';
import { catalog, leaveStore, openCustom, openInstall, renderApps, showStore } from './choose';
import { suggested } from '../choose/Choose';
import { clearJob, cliProgress, startJob } from '../jobs';
import { focusScreen, navigate } from '../app';
import { setHealthApps, setHealthChecks, setHealthVerdict } from '../status/healthLine';
import { backupsData, redrawBackups } from './backups';
import { loadSeen, saveSeen } from '../status/changed';
import { $, errorText, go, notOnPhone, onPhone, osName, settingList, showError, thisMachine } from '../core';

// Status
export let statusById: Record<string, api.AppStatus> = {}; // the latest status, best effort: empty while the runtime is down

// The apps the battery saver paused, and those stopped on purpose, from the last Status.
let batteryPaused = new Set<string>();
let held: Record<string, stopped.Stop> = {};
// Each app's share of the watchdog's passing checks this week (0 to 1).
let weekUp = {};
let outages: Record<string, health.Outage[]> = {};
let backupsAsked = 0;
// The Backups and This Mac cards redraw as their reads come in.
backupsData.watch(() => { if (lastStatus) renderTiles(lastStatus); });
// A warning closed with ×: the card, the rows and Fix's count drop it at once.
onDismiss(() => { if (lastStatus) { renderTiles(lastStatus); renderAppList(lastStatus); } });
onMachine(() => { if (lastStatus) renderTiles(lastStatus); });
/** Last night's copies for the Backups card: how many are fresh of those not waiting for a drive, when, and which were skipped. */
function lastNight() {
  const o = backupsData.value;
  if (!o) return null;
  const copies = o.copies || [];
  const counted = copies.filter((c) => c.state !== 'paused');
  const at = o.lastRun && !o.lastRun.startsWith('0001') ? new Date(o.lastRun) : null;
  return {
    copied: counted.filter((c) => c.state === 'fresh').length, of: counted.length,
    skipped: counted.filter((c) => c.state === 'stale').map((c) => c.name),
    at: at ? `Last run ${at.toLocaleDateString('en-US', { weekday: 'short' })} ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Not run yet',
  };
}
// Each app as you last saw it on Status, for the dots on what changed since (status/changed.ts).
let seen = loadSeen();

let savingsHistory: savings.Point[] = [];
let lastAttention = -1;
function weekSquares(): { days: string[]; titles: string[]; checked: string } | null {
  if (!lastWatch) return null;
  const run = lastWatch.lastRun && !lastWatch.lastRun.startsWith('0001') ? `Checked ${ago(lastWatch.lastRun)}` : '';
  const daily = lastWatch.daily || [];
  if (daily.length) {
    const downNow = (lastWatch.failing || []).length > 0;
    const days = daily.map((d, i) => (!d.failed ? (d.runs ? 'ok' : 'none') : i === daily.length - 1 && downNow ? 'bad' : 'warn'));
    const titles = daily.map((d) => {
      const day = new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
      return `${day}: ${d.failed ? (d.failed === 1 ? '1 app down for a while' : `${d.failed} apps down for a while`) : d.runs ? 'every app answered' : 'not checked'}`;
    });
    return { days, titles, checked: run };
  }
  const all = Object.values(lastWatch.outages || {}).flat();
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - (6 - i));
    const end = new Date(start); end.setDate(end.getDate() + 1);
    const hit = all.filter((o) => new Date(o.from) < end && (!o.to || new Date(o.to) >= start));
    return !hit.length ? 'ok' : i === 6 && hit.some((o) => !o.to) ? 'bad' : 'warn';
  });
  return { days, titles: [], checked: run };
}
async function pauseFrom(paused: boolean) {
  try { await go().SetUpdatesPaused(paused); } catch (err) { showError(err); }
  await loadStatus();
}
function renderTiles(st: api.Status) {
  const trouble = st.apps.filter((a) => troubled(a, st.stopped));
  mountTiles($('tiles'), {
    status: st,
    history: savingsHistory,
    onPause: pauseFrom,
    onChoose: () => pickStatusPart('find'),
    words: (a) => stateOf(a, batteryPaused, held)[1],
    start: (a) => appActions.act(a, 'start'),
    logs: (a) => { pageOpener.open(a.id); requestAnimationFrame(() => document.getElementById('appLog')?.scrollIntoView({ block: 'start' })); },
    open: (a) => pageOpener.open(a.id),
    backups: lastNight(),
    nights: backupsData.value?.nights,
    week: weekSquares(),
    startAll: (apps) => { groupAct(apps.filter((a) => a.state === 'stopped'), 'start', () => {}); },
    fix: fixGroup,
    seeAll: () => showEveryApp(),
    openBackups: () => navigate('backups'),
    mac: machineNow(),
    machine: onPhone() || phoneMachine?.memory ? phoneMachine : null,
    pauseInCard: onPhone(),
    appsMemory: lastStats.reduce((n, x) => n + parseMem(x.mem), 0),
    dns: dnsTrouble,
    // On this computer only: a phone can't switch the relay, and AdGuard Home's page has no DNS card there.
    dnsActions: onPhone() ? undefined : { answer: () => dnsRelayer.answer(), open: () => pageOpener.open('adguard-home') },
  });
  // The Backups card's numbers: Backups' own read, asked from here at most once a minute (and kept ten minutes).
  if (!backupsData.value && Date.now() - backupsAsked > 60000) { backupsAsked = Date.now(); backupsData.fresh(10 * 60000); }
  const n = trouble.length;
  $('statusCount').textContent = n ? String(n) : '';
  // Health in one line, at the top of the other screens: these, in their rows' words.
  setHealthApps(trouble.map((a) => ({ id: a.id, name: a.name, words: stateOf(a, batteryPaused, held)[1] })), () => { navigate('status'); pickStatusPart('overview'); });
  // The same count on the Dock icon (the Mac), as Mail shows unread mail;
  // a phone has no Dock.
  if (n !== lastAttention && !document.documentElement.classList.contains('companion')) {
    lastAttention = n;
    Promise.resolve(go().SetAttention(n)).catch(() => {});
  }
  // Fix it for what it can repair: baseline apps down, or unwell ones
  // (a stopped optional app was stopped on purpose).
  // It says how many, and names them on hover (the owner, Nov 28: a bare "Fix it" said nothing of what it fixes).
  labelPause(st);
  // Less the warnings closed with × (status/dismissed.ts): the app's page still offers its repair.
  const fixable = st.apps.filter(attention);
  const fixN = Math.max(fixable.length, st.missing || 0);
  $('fixIt').hidden = !fixN;
  $('fixIt').textContent = fixN === 1 ? 'Fix 1 app' : `Fix ${fixN} apps`;
  $('fixIt').title = fixable.map((a) => `${a.name}: ${a.settingsChanged && a.state === 'running' && a.health !== 'unhealthy' && !a.notAnswering ? 'its settings changed' : a.state === 'missing' ? 'missing' : a.notAnswering ? 'not answering' : 'unwell'}`).join('\n');
}

mountShowAll($('statusAllBox'));
// Before the first reading (a first run, with no last reading to show): said, not a blank page (Home audit F6).
mountStatusNote($('statusNote'), { text: 'Reading the apps…' });

// The app list from the status last loaded; opening or folding a category
// is the list's own (AppList.tsx), so it never asks the runtime.
let lastStatus: api.Status | null = null;
/** The catalog's category of the apps between Seerr and Jellyfin, and what its folded line says. */
const automation = 'media-automation';
const automationSummary = 'Finds and downloads what you ask for in Seerr';
// Each category's line on Home, in the household's words, as Media automation's is: what it does, not its apps' names
// (the owner, Nov 29: "Nginx Proxy Manager +3" beside "Finds and downloads what you ask for"). The names are on its page.
const summaries: Record<string, string> = {
  network: 'Ad blocking and reaching your apps',
  security: 'Passwords, alerts, and sign-in protection',
  system: 'Backups, health checks, and updates',
  cloud: 'Your files, synced and shared',
  documents: 'Paperwork, scanned and searchable',
  finance: 'Your budget and bills',
  media: 'Films, shows, music, and books',
  household: 'Recipes, lists, and the home',
  [automation]: automationSummary,
};
function renderAppList(st: api.Status) {
  const trouble = (a) => a.health === 'unhealthy' || a.health === 'restarting' || a.state === 'missing';
  const catOf = Object.fromEntries((catalog?.apps || []).map((x) => [x.id, x.category]));
  if (catOf.seerr === automation) catOf.seerr = 'media';
  const byId = Object.fromEntries(st.apps.map((a) => [a.id, a]));
  const pinned = (st.pinned || []).map((id) => byId[id]).filter((a) => a && !trouble(a));
  const rest = (a: api.AppStatus) => !trouble(a) && !pinned.includes(a);
  const groups: { label: string; id: string; apps: api.AppStatus[]; alert?: boolean; pinned?: boolean; summary?: string }[] = [{ label: 'Needs a look', id: 'attention', apps: st.apps.filter(trouble), alert: true },
    { label: 'Pinned', id: 'pinned', apps: pinned, pinned: true },
    ...[...(catalog?.categories || [])].sort((x, y) => Number(x.id === automation) - Number(y.id === automation))
      .map((c) => ({ label: c.id === automation ? 'Media automation' : c.label, id: c.id, apps: st.apps.filter((a) => rest(a) && catOf[a.id] === c.id), summary: summaries[c.id] })),
    { label: 'Other', id: 'other', apps: st.apps.filter((a) => rest(a) && !(catalog?.categories || []).some((c) => c.id === catOf[a.id])) }].filter((g) => g.apps.length);
  appList = { groups, pending, catalog, weekUp, outages, seen, batteryPaused, held, busy: appsBusy, companion: document.documentElement.classList.contains('companion'), os: osName, on: appListActions, memory, unkept, icons };
  // The first three of each category's icons, each read once while the app is open (the list redraws as they arrive).
  wantIcons(groups.flatMap((g) => g.apps.slice(0, 3).filter((x) => x.state !== 'missing' && !shippedLogo(x.id)).map((x) => x.id)));
  mountAppList($('statusRows'), appList);
  if (!unkept) refreshUnkept();
  const cats = [...(catalog?.categories || [])].sort((x, y) => Number(x.id === automation) - Number(y.id === automation));
  const own = st.apps.filter((a) => !cats.some((c) => c.id === catOf[a.id]));
  const installed = new Set(st.apps.map((a) => a.id));
  statusParts = [
    ...cats.map((c) => ({ id: c.id, label: c.id === automation ? 'Media automation' : c.label, apps: st.apps.filter((a) => catOf[a.id] === c.id),
      add: (catalog?.apps || []).filter((x) => x.category === c.id && x.kind !== 'helper' && !installed.has(x.id) && !(c.id === automation && x.id === 'seerr')) })),
    { id: 'own', label: 'Your own apps', apps: own, add: [] },
  ];
  // Seerr sits in Media (above): its shelf too.
  const seerr = (catalog?.apps || []).find((x) => x.id === 'seerr');
  const media = statusParts.find((p) => p.id === 'media');
  if (seerr && media && !installed.has('seerr') && !media.add.includes(seerr)) media.add.push(seerr);
  statusSide = statusParts.map((p) => ({ key: p.id, label: p.label, icon: sideIcons[p.id] || sideIcons.other, total: p.apps.length,
    dot: p.apps.some((a) => troubled(a, st.stopped)) }));
  drawStatusSide();
  drawStatusPart();
  drawPanel();
}

function drawPanel() {
  const list = listView();
  $('status').classList.toggle('listview', list);
  mountCategoryPanel($('statusPanel'), list || !statusParts.length ? null : {
    rows: statusParts.filter((p) => p.apps.length).map((p) => ({ id: p.id, label: p.label, apps: p.apps, stopped: p.apps.filter((a) => lastStatus && troubled(a, lastStatus.stopped)).map((a) => a.name), summary: summaries[p.id] })),
    icons, open: (id) => pickStatusPart(id), fix: fixGroup,
  });
}

// The yellow's action (the owner, Dec 1): restart the apps it names, which applies new settings and is the fix for
// one unwell or not answering; start one missing. One at a time, each row saying so (groupAct).
function fixGroup(apps: api.AppStatus[]) {
  const gone = apps.filter((a) => a.state === 'missing'), rest = apps.filter((a) => a.state !== 'missing');
  void (async () => {
    if (rest.length) await groupAct(rest, 'restart', () => {});
    if (gone.length) await groupAct(gone, 'start', () => {});
  })();
}
onListView(drawPanel);

// Status's menu in the sidebar (parts/SideMenu): Overview, then each category, your own apps last; a pick shows that
// category's page (status/CategoryPage) in place of the overview.
interface StatusPart { id: string; label: string; apps: api.AppStatus[]; add: api.App[] }
let statusParts: StatusPart[] = [];
let statusSide: SideItem[] = [];
let statusHere = 'overview';
/** What Backups counts (screens/backups.ts): copies gone stale for a reason of their own, on Backups' item in the menu. */
let backupProblems = 0;
export function setBackupProblems(n: number) { if (n !== backupProblems) { backupProblems = n; drawStatusSide(); } }
/** Draws Status' menu again as the screen changes (app.ts's show): Backups marked while it shows. */
export function statusSideChanged() { drawStatusSide(); }
function drawStatusSide() {
  drawTop();
  const onBackups = $('backups').classList.contains('active');
  const menu = {
    label: 'Home', here: onBackups ? 'backups' : statusHere, pick: pickStatusPart,
    items: [{ key: 'overview', label: 'Overview', icon: sideIcons.overview }, { key: 'analytics', label: 'Analytics', icon: sideIcons.analytics }, { key: 'subscriptions', label: 'Subscriptions', icon: sideIcons.finance },
      { key: 'backups', label: 'Backups', icon: sideIcons.backups, count: backupProblems || undefined }, ...statusSide],
  };
  // The sidebar's, and on a phone's narrow page the same items as a row of chips atop Status (the tab bar has no room).
  mountSideMenu($('statusSide'), menu);
  mountSideDropdown($('statusChips'), onPhone() ? { ...menu, label: 'Home’s pages', here: statusHere.startsWith('add:') ? '' : statusHere,
    shown: statusHere === 'find' ? { key: 'find', label: 'All apps', icon: sideIcons.apps } : undefined } : null);
}
/** Shows the overview, or the category picked, with the apps as last read. */
/** The Status page an app's page to add was opened from (a category, All apps), for its breadcrumbs and Back. */
let storeFrom = 'overview';
/** Every page of Home but its overview opens with the same breadcrumbs, Home and back to it (the owner, Nov 28:
 * Analytics and Subscriptions had none where a category's page and Backups had them). */
const home = [{ label: 'Home', go: () => pickStatusPart('overview') }];
function drawStatusPart() {
  const section = $('status');
  if (statusHere.startsWith('add:')) {
    section.dataset.part = 'add';
    mountAnalytics($('statusPart'), null);
    mountCategoryPage($('statusPart'), null);
    const fromLabel = storeFrom === 'find' ? 'All apps' : statusParts.find((p) => p.id === storeFrom)?.label;
    const trail = [{ label: 'Home', go: () => pickStatusPart('overview') }, ...(fromLabel ? [{ label: fromLabel, go: () => pickStatusPart(storeFrom) }] : [])];
    showStore(statusHere.slice(4), trail);
    return;
  }
  leaveStore();
  if (statusHere === 'analytics') {
    section.dataset.part = 'analytics';
    mountCategoryPage($('statusPart'), null);
    const disk = onPhone() ? phoneMachine : machineNow()?.i.disks?.[0] || null;
    mountAnalytics($('statusPart'), {
      trail: home, stats: lastStats, history: usageHistory, totals, cores: onPhone() ? undefined : navigator.hardwareConcurrency || undefined,
      disk: disk && disk.total ? { free: disk.free, total: disk.total, low: disk.low } : null, storage: lastStorage,
      apps: lastStatus?.apps || [], catalog, icons, page: (a) => pageOpener.open(a.id),
      // Memory nearly full (the watchdog's): Stop on one of the biggest, as its row's Stop.
      pressure: lastWatch?.memory || null,
      stop: (id) => { const a = lastStatus?.apps.find((x) => x.id === id); if (a) void runAppAction(a, 'stop'); },
    });
    return;
  }
  mountAnalytics($('statusPart'), null);
  if (statusHere === 'subscriptions') {
    section.dataset.part = 'subscriptions';
    mountCategoryPage($('statusPart'), null);
    if (!offersAsked) { offersAsked = true; Promise.resolve((go() as any).SavingsRows?.()).then((o) => { offers = o || []; if (statusHere === 'subscriptions') drawStatusPart(); }, () => { offers = []; }); }
    mountSubscriptions($('statusPart'), {
      trail: home, offers, running: new Set((lastStatus?.apps || []).filter((a) => a.state === 'running').map((a) => a.id)), catalog, icons, history: savingsHistory,
      open: (id) => (statusById[id] && statusById[id].state !== 'missing' ? pageOpener.open(id) : pickStatusPart('add:' + id)),
    });
    return;
  }
  mountSubscriptions($('statusPart'), null);
  // Find an app (the overview's box, or no apps yet): every app here and every one to add, the sets first.
  if (statusHere === 'find' && appList && lastStatus) {
    section.dataset.part = 'find';
    const installed = new Set(lastStatus.apps.map((a) => a.id));
    const sets = (catalog?.presets || []).filter((p) => !p.id.startsWith('stack:')).sort((x, y) => Number(!!y.starter) - Number(!!x.starter));
    mountCategoryPage($('statusPart'), {
      label: 'All apps', trail: home, apps: lastStatus.apps, add: (catalog?.apps || []).filter((x) => x.kind !== 'helper' && !installed.has(x.id)), list: appList,
      goes: catalog ? catalog.apps.filter((x) => x.kind !== 'helper' && suggested(x, { catalog, status: statusById }).length) : [],
      here: appList.companion ? 'On the server' : 'On ' + thisMachine.replace(/^This/, 'this'), addLabel: 'Add apps', sets, find: findText,
      install: (id) => openInstall([id]), installSet: (id) => { const p = catalog?.presets.find((x) => x.id === id); if (p) openInstall(p.apps, { set: id }); },
    });
    return;
  }
  const part = statusHere === 'overview' ? undefined : statusParts.find((p) => p.id === statusHere);
  if (part) section.dataset.part = part.id; else delete section.dataset.part;
  if (!part || !appList) { mountCategoryPage($('statusPart'), null); return; }
  wantIcons(part.apps.filter((a) => a.state !== 'missing' && !shippedLogo(a.id)).map((a) => a.id));
  mountCategoryPage($('statusPart'), {
    label: part.label, apps: part.apps, add: part.add, list: appList, trail: home,
    here: appList.companion ? 'On the server' : 'On ' + thisMachine.replace(/^This/, 'this'),
    install: (id) => openInstall([id]),
    addOwn: part.id === 'own' ? openCustom : undefined,
  });
}
/** What was typed in the overview's Find an app, for the page it opens. */
let findText = '';
// The overview's Find an app: what's typed opens All apps with it, the box there taking over.
$('statusFind').addEventListener('input', (e) => {
  const box = e.currentTarget as HTMLInputElement, text = box.value;
  box.value = '';
  pickStatusPart('find', text);
});
export function pickStatusPart(key: string, find = '') {
  // Backups is its own page, kept as it was (its panels and jobs), shown as one of Status'.
  if (key === 'backups') { navigate('backups'); focusScreen('backups'); return; }
  findText = find;
  if (!$('status').classList.contains('active')) navigate('status');
  if (key === statusHere && key !== 'find') { goToPart('status', null); return; }
  if (key.startsWith('add:') && !statusHere.startsWith('add:')) storeFrom = statusHere;
  statusHere = key;
  drawStatusSide();
  drawStatusPart();
  goToPart('status', null);
  tabChanged();
}
// Each of Status' pages (Overview, Analytics, a category, All apps) a step for Back and Forward, and the app's page
// knows which one it was opened from (its breadcrumbs: Status › Media › Navidrome).
keepsTabs('status', () => statusHere, (key) => { statusHere = key; drawStatusSide(); drawStatusPart(); });
/** The Status page an app's page was opened from, for its breadcrumbs: its name and how to go back to it. */
export function statusCrumb(): { label: string; go: () => void } | null {
  if (statusHere === 'overview') return null;
  const label = statusHere === 'analytics' ? 'Analytics' : statusHere === 'find' ? 'All apps' : statusParts.find((p) => p.id === statusHere)?.label;
  return label ? { label, go: () => { navigate('status'); } } : null;
}

// The passwords and keys of each app not ticked Saved yet: a dot on its ⚙
// (Sign-in details), read once Status shows and again after each tick.
onIcon(() => { if (appList) mountAppList($('statusRows'), (appList = { ...appList, icons: { ...icons } })); });
export let unkept: Record<string, number> | undefined;
async function refreshUnkept() {
  try { unkept = (await go().Unkept()) || {}; } catch { unkept = {}; }
  if (appList) mountAppList($('statusRows'), (appList = { ...appList, unkept }));
  unkeptChanged.forEach((f) => f());
}
/** Called when the dots change (an app's page redraws its own). */
export const unkeptChanged = new Set<() => void>();

async function answerPages(st: api.Status) {
  let why: Record<string, string>;
  try { why = await go().Answers(); } catch { return; }
  applyAnswers(st, why);
}
function applyAnswers(st: api.Status, why: Record<string, string>) {
  if (lastStatus !== st) return;
  let changed = false;
  for (const a of st.apps) {
    if (!(a.id in why) || (a.notAnswering || '') === why[a.id]) continue;
    a.notAnswering = why[a.id] || undefined;
    changed = true;
  }
  st.checking = false;
  if (!changed) return;
  renderTiles(st);
  renderAppList(st);
}

// A crash of the app, the menu bar item, or the agent since it was last
// waved away: a note at the top of Status, whose button makes the report.
async function loadCrash() {
  let c: crash.Crash | null = null;
  try { c = await go().LastCrash(); } catch { /* an older backend */ }
  showCrash(c);
}
function showCrash(c: crash.Crash | null) {
  const seen = () => go().CrashSeen().catch(() => {}).then(loadCrash);
  mountCrashNote($('crashNote'), {
    crash: c,
    send: () => { seen(); navigate('settings'); showSettingsPage(thisMachine); $('report').click(); },
    hide: seen,
  });
}

// Status as last read (store.ts), with the cards beside it read alongside.
export const statusData = store(() => { loadFolds(); return readStatus(); });
// The agent's last reading, drawn at once when the window opens (marked
// with its age) while Status reads a fresh one; none once that is in.
let remembered: api.Reading | null = null;
export async function drawRemembered(last: Promise<api.Reading | null>) {
  let r: api.Reading | null = null;
  try { r = await last; } catch { return; } // an older agent or phone companion
  if (!r || statusData.value || statusData.error) return; // none, or the fresh one came first
  remembered = r;
  statusData.set(r.status);
  statusData.stale(); // read when Status shows
}
statusData.watch(drawStatus);

// The verdict atop Overview (the companion's Verdict): only where the computer turned it on (Host's verdict, HOME_VERDICT).
// Read with Status, at most every 30 seconds; a fix reads it again, so what it says is checked, not assumed.
let health: HealthAnswer | null = null;
let healthAt = 0;
const canChangeHere = () => !onPhone() || document.documentElement.classList.contains('can-change');
/** Turns a watched group's checks on or off, then reads Status and the verdict afresh: what shows is what was read. */
export async function watchOutside(project: string, on: boolean): Promise<boolean> {
  try { await (go() as any).SetOutsideWatched(project, on); } catch (e) { showError(e); return false; }
  await loadStatus();
  await readHealth(true);
  return true;
}
/** What Settings › General says with, on the web page where the verdict is on; null otherwise. */
export const machineHealth = () => (health ? { health, status: lastStatus, groups: lastStatus ? groupCounts({ status: lastStatus, catalog, health, canChange: false, page: () => {}, check: () => {} }) : [] } : null);
/** Home has its first answer, or won't get one: what waited for it shows (dist/first.js). */
const homeAnswered = () => document.documentElement.classList.remove('homewait');
/** The web page as one page: the top row in place of the side menu, where Home opens with the verdict. */
function drawTop() {
  // Until the computer has said (Host), the page stays as this device last had it (dist/first.js), and keeps what it says.
  const root = document.documentElement, kiosk = root.classList.contains('kiosk');
  const on = !kiosk && (hostData.value ? verdictOn() : root.classList.contains('onepage'));
  if (onPhone() && hostData.value && !kiosk) try { if (on) localStorage.setItem('homelab.onepage', '1'); else localStorage.removeItem('homelab.onepage'); } catch { /* not kept: the side menu shows first next time */ }
  if (!on) homeAnswered();
  document.documentElement.classList.toggle('onepage', on);
  $('topRow').hidden = !on;
  const atHome = $('status').classList.contains('active') && statusHere === 'overview';
  mountMachinePill($('machinePill'), on ? health?.machine.name || 'Settings' : '', () => { showSettingsPage('General'); navigate('settings'); },
    atHome ? undefined : () => { if (!nav.back()) pickStatusPart('overview'); });
}
$('topHome').onclick = () => pickStatusPart('overview');
/** What the side menu and Home's old header led to, for Settings › General; none where they are still there. */
export function moreItems(): MoreItem[] {
  if (!verdictOn()) return [];
  const page = (label: string, key: string, value?: string): MoreItem => ({ label, value, does: 'open', open: () => pickStatusPart(key) });
  const act = (label: string, id: string): MoreItem => ({ label, does: 'start', open: () => { pickStatusPart('overview'); $(id).click(); } });
  const left = progress(stepsData.value || []).left;
  return [
    page('Analytics', 'analytics'), page('Backups', 'backups'), page('Subscriptions', 'subscriptions'), page('All apps', 'find'),
    ...statusSide.map((s) => page(s.label, s.key, s.total ? String(s.total) : undefined)),
    ...(left ? [{ label: 'Setup', value: `${left} left`, does: 'open', open: () => navigate('setup') }] : []),
    ...(canChangeHere() ? [act('Update apps', 'updateAll'), act('Connect apps', 'connect'), act('Clean up old containers', 'cleanup')] : []),
    { label: 'Send a report', does: 'start', open: () => $('phoneReport').click() },
  ];
}
function drawVerdict() {
  drawTop();
  setHealthVerdict(health && { text: health.headline, tone: ({ good: 'ok', look: 'warn', down: 'bad' } as const)[health.verdict] });
  generalChanged();
  mountVerdict($('verdict'), $('healthBox'), { answer: health, canChange: canChangeHere(), fix: healthFix });
  // The Stack takes the app list's place; without an answer, or while Status can't be read, the list is there as before.
  drawStack(health && lastStatus ? { status: lastStatus, catalog, health, canChange: canChangeHere(), cores: phoneMachine?.cores, watch: lastWatch, copies: backupsData.value?.copies, page: (id) => pageOpener.open(id), check: showCheck, find: (text) => pickStatusPart('find', text) } : null);
  drawMachine(health && lastStatus ? { health, facts: phoneMachine, stats: lastStats, storage: lastStorage, catalog, check: showCheck, paused: !!lastStatus.updates?.paused, onPause: pauseFrom } : null);
  // Last: the machine's cards take the old ones' place only with its facts (or without them, once they can't be read).
  if (health && lastStatus && machineIn) homeAnswered();
}
// Only the companion serves it: the desktop app has no Verdict.
const verdictOn = () => onPhone() && !!(hostData.value?.i as any)?.verdict;
async function readHealth(now = false) {
  if (!verdictOn()) { if (health) { health = null; drawVerdict(); } noActivity(); return; }
  if (flowRunning() || (!now && Date.now() - healthAt < 30000)) return;
  healthAt = Date.now();
  try { health = await (go() as any).Verdict(); } catch (e) {
    // An answer that couldn't be read again is not kept: an old "All good" would be a claim nobody checked.
    closeHealth();
    health = null;
    if (now && !notOnPhone(e)) showError(e);
  }
  drawVerdict();
  if (!health) homeAnswered();
}
/** What each fix does on this page. One it can't do has none: its words say what to do. */
function healthFix(c: HealthCheck) {
  const goes = (label: string, there: () => void) => ({ changes: false, label, run: () => { closeHealth(); there(); } });
  const flow = lastStatus && flowFor(c, { status: lastStatus, catalog });
  if (flow) return { changes: true, flow };
  switch (c.fix?.target) {
    case 'recheck': return { changes: false, run: () => readHealth(true) };
    case 'backup-photos': case 'backups': return goes('Open Backups', () => navigate('backups'));
    case 'storage': return goes('Open Analytics', () => pickStatusPart('analytics'));
    case 'TZ': return goes('Open Settings', () => showSettings(['TZ']));
  }
  return null;
}
const activityContext = () => ({ status: lastStatus, catalog, canChange: canChangeHere(), open: (id: string) => pageOpener.open(id) });
onFlowEnded(() => { void loadStatus(); void readHealth(true); void readActivity(activityContext, true); });
// Activity is drawn with every Status (what can start again depends on it), and read at most every 30 seconds.
const readBoth = () => { drawTop(); if (health) drawVerdict(); void readHealth(); if (verdictOn()) { void readActivity(activityContext); void readMachine().then((fresh) => { if (fresh && health) drawVerdict(); }); } };
statusData.watch(readBoth);
hostData.watch(readBoth);
// Backups says why a stale copy is stale from its app's state: drawn again as it changes.
statusData.watch(() => redrawBackups());
// The groups folded on Status are the computer's, the same on every device: read each time Status is (statusData),
// and saved as they're picked. A device that may only look is refused, and keeps its own.
function loadFolds() { Promise.resolve(go().StatusFolds()).then((p) => { if (p) foldsFromComputer(p); }).catch(() => { /* this device's own */ }); }
onFoldsPicked((picked) => { Promise.resolve(go().SetStatusFolds(picked)).catch(() => { /* this device's own */ }); });
export function loadStatus() { return statusData.load(); }

let boardNo = 0; // the latest board asked for
/** The computer's free space and power, on a phone (the machine card), for This machine; null until read, or from a computer that doesn't send it. */
let phoneMachine: MachineFacts | null = null;
let machineIn = false; // its facts have come, or could not be read
let machineAt = 0; // when the computer last asked for the machine card
let boardStatus: api.Status | null = null; // its Status, once in
let boardFailed = false; // its Status could not be read
let boardAnswers: Record<string, string> | null = null; // its pages' answers, once in
async function readStatus() {
  const want = ['watchdog', 'crash', 'storage'];
  if (onPhone() || Date.now() - machineAt > 60000) { machineAt = Date.now(); want.push('machine'); }
  if (!savingsHistory.length) want.push('savings');
  if (Date.now() - usageAt >= 9000) { usageAt = Date.now(); want.push('usage'); }
  const n = ++boardNo;
  boardStatus = boardAnswers = null;
  boardFailed = false;
  try {
    const st = boardServed
      ? await go().StatusBoard(n, want).catch((e) => {
        if (!notOnPhone(e)) throw e;
        boardServed = false;
        return statusAlone(n, want);
      })
      : await statusAlone(n, want);
    if (n === boardNo) boardStatus = st;
    return st;
  } catch (e) {
    if (n === boardNo) boardFailed = true;
    // The cards that ask the runtime were not read: due again next time.
    if (want.includes('usage')) usageAt = 0;
    throw e;
  }
}

let boardServed = true;
const singly: Record<string, string> = { watchdog: 'Watchdog', savings: 'SavingsHistory' };
async function statusAlone(n: number, want: string[]) {
  const st = await go().Status();
  for (const name of want.filter((w) => singly[w])) {
    (go() as any)[singly[name]]().then((data) => showCard({ board: n, name, data }), (e) => showCard({ board: n, name, data: null, error: errorText(e) }));
  }
  return st;
}

window.runtime?.EventsOn?.('status:card', showCard);
function showCard(c) {
  // While Status cannot be read only a crash shows (it may say why).
  if (c.board === boardNo && boardFailed && c.name !== 'crash') return;
  const err = c.error ? new Error(c.error) : null;
  const data: any = c.data;
  switch (c.name) {
    case 'watchdog': showWatchdog(err ? null : data); break;
    case 'crash': showCrash(err ? null : data); break;
    case 'savings':
      savingsHistory = (!err && data) || [];
      if (lastStatus) renderTiles(lastStatus);
      break;
    case 'storage': lastStorage = err ? null : data; if (statusHere === 'analytics') drawStatusPart(); break;
    case 'machine':
      phoneMachine = err ? null : data;
      machineIn = true;
      // The web page's foot says what the computer's does: its free space and power, with how it is.
      if (onPhone() && phoneMachine?.total) {
        const m = phoneMachine;
        drawFoot({ machine: { words: `${bytes(m.free)} free${m.power === 'battery' ? ' · on battery' : m.power === 'plugged' ? ' · plugged in' : ''}`, tone: m.low ? 'bad' : m.power === 'battery' ? 'warn' : 'ok' } });
      }
      if (lastStatus) renderTiles(lastStatus);
      if (health) drawVerdict();
      break;
    case 'usage': showUsage((!err && data) || []); if (health) drawVerdict(); break;
    case 'answers':
      if (c.board !== boardNo) return;
      boardAnswers = data || {};
      if (boardStatus) applyAnswers(boardStatus, boardAnswers);
  }
}

// Starts the container runtime from Home's note, then reads the apps again until it answers (a minute and a half at
// most: Docker Desktop can take that long). Its error, if it can't be opened, is the note's to show.
async function startRuntime() {
  await go().StartRuntime();
  for (let i = 0; i < 45 && statusData.error; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    await statusData.load();
  }
}

function drawStatus() {
  const kept = !statusData.error && statusData.value === remembered?.status;
  $('statusAge').hidden = !kept;
  if (kept) $('statusAge').textContent = `As it was ${Date.now() - new Date(remembered!.at).getTime() < 60000 ? 'a few seconds ago' : ago(remembered!.at)}; checking now…`;
  if (statusData.error) {
    // Most often the container runtime is not running: say so plainly.
    statusById = {};
    if (catalog) renderApps();
    appList = lastStatus = null;
    clearAppList($('statusRows'));
    $('statusRows').closest('table').hidden = true;
    mountOutside($('statusOutside'), { stacks: [], watch: lastWatch });
    $('tiles').replaceChildren();
    const e: any = statusData.error;
    mountStatusNote($('statusNote'), { text: '', down: String((e && e.message) || e), runtime: hostData.value?.i.runtime, start: onPhone() ? undefined : startRuntime });
    return;
  }
  const st = statusData.value!;
  statusById = Object.fromEntries(st.apps.map((a) => [a.id, a]));
  if (catalog) renderApps(); // Choose apps ticks what runs
  batteryPaused = new Set(st.batteryPaused || []);
  held = st.stopped || {};
  forgetMended(st.apps);
  renderTiles(st);
  showWall();
  $('statusRows').closest('table').hidden = false;
  lastStatus = st;
  renderAppList(st);
  // The stacks run outside the homelab, read only (data/outside.json).
  mountOutside($('statusOutside'), { stacks: st.outside || [], watch: lastWatch });
  if (st.checking && !kept) {
    if (st !== boardStatus) answerPages(st);
    else if (boardAnswers) applyAnswers(st, boardAnswers);
  }
  const waiting = [...new Set(st.apps.filter((a) => a.state === 'stopped' && a.waitingFor).map((a) => a.waitingFor.replace(/^\/Volumes\//, '')))];
  mountStatusNote($('statusNote'), { text: [waiting.length ? `Plug in ${waiting.join(' and ')}: the apps waiting for ${waiting.length === 1 ? 'it' : 'them'} start within 15 minutes of ${waiting.length === 1 ? 'it' : 'them'} appearing.` : '',
    batteryPaused.size ? `On battery: ${batteryPaused.size} app${batteryPaused.size === 1 ? '' : 's'} paused until this computer is plugged in (Settings › Battery saver).` : '',
    st.unmatched === 1 ? '1 other container on this machine isn’t a catalog app.' : st.unmatched ? `${st.unmatched} other containers on this machine aren’t catalog apps.` : ''].filter(Boolean).join(' ') });
}

let wallAt = 0;
async function showWall() {
  const el = $('wallCard');
  if (!document.documentElement.classList.contains('wallcard')) { el.hidden = true; return; }
  if (!el.hidden && Date.now() - wallAt < 5 * 60000) return;
  wallAt = Date.now();
  try {
    mountWallCard(el, await go().FinancesWall());
    el.hidden = false;
  } catch {
    el.hidden = true; // not allowed it after all, or the computer is away
  }
}
setInterval(() => { if (!$('wallCard').hidden) { wallAt = 0; showWall(); } }, 60000);

// The watchdog's summary: the failing checks that are no app's, for the line on the other screens, and each app's
// week and outages, for its row.
let lastWatch: health.Summary | null = null;
// The watchdog's check of how the household's devices reach AdGuard Home's DNS (cmd/homelab/dnsguard.go): its words
// go across Home's top, as they say what changed and how to fix it for good.
const homeDNSCheck = 'home dns';
let dnsTrouble = '';
function showWatchdog(w: health.Summary | null) {
  lastWatch = w;
  const apps = new Set((catalog?.apps || []).map((a) => a.id));
  setHealthChecks((w?.failing || []).map((f) => (f.name === homeDNSCheck ? "the devices' DNS" : f.name)).filter((name) => !apps.has(name)));
  const dns = (w?.failing || []).find((f) => f.name === homeDNSCheck)?.problem || '';
  if (dns !== dnsTrouble) { dnsTrouble = dns; if (lastStatus) renderTiles(lastStatus); }
  if (!w) return;
  weekUp = w.week || {};
  outages = w.outages || {};
  if (appList && lastStatus) renderAppList(lastStatus); // the week on the rows
  if (lastStatus) mountOutside($('statusOutside'), { stacks: lastStatus.outside || [], watch: w }); // their checks' results
  if (statusHere === 'analytics') drawStatusPart(); // Memory nearly full
}

// What each person keeps in Immich, as the nightly backup last read it (Analytics' drives).
let lastStorage: storage.Record | null = null;

// Each running app's processor and memory now (docker stats), read at most every 9 seconds, for Analytics.
let usageAt = 0;
async function loadUsage() {
  if (Date.now() - usageAt < 9000) return;
  usageAt = Date.now();
  let stats: docker.Stat[];
  // A read that fails (the runtime busy, or a phone's computer from before it served Usage) keeps the last reading
  // for a minute rather than blanking Analytics' figures between them.
  try { stats = await go().Usage(); } catch { if (Date.now() - statsAt < 60000) return; stats = []; }
  showUsage(stats);
}
function showUsage(stats: docker.Stat[]) {
  recordUsage(usageHistory, stats);
  recordTotals(totals, stats, catalog);
  if (stats.length) statsAt = Date.now();
  lastStats = stats;
  if (statusHere === 'analytics') drawStatusPart();
  // Each group's memory on its heading and in its menu.
  memory = memoryByApp(stats, catalog);
  if (appList) mountAppList($('statusRows'), (appList = { ...appList, memory }));
  // The machine card's memory bar: what the apps hold now.
  if (lastStatus) renderTiles(lastStatus);
}
let memory: Record<string, number> | undefined;
/** The latest stats, and the whole machine's since Status opened (Analytics). */
let lastStats: docker.Stat[] = [];
let statsAt = 0; // when a reading last had the apps in it
const totals: Totals = { at: [], cpu: [], mem: [] };
// While Status is open (and the window shown), usage is sampled every 10
// seconds for the card's lines.
const usageHistory: UsageHistory = new Map();
setInterval(() => { if (!document.hidden && $('status').classList.contains('active')) loadUsage(); }, 10000);


// What the app list's rows do.
const appListActions: AppListActions = {
  act: (a, action) => (action === 'update' ? showUpdate(a) : runAppAction(a, action)),
  openNative: (a) => go().OpenNativeApp(a.id).then(() => { setTimeout(loadStatus, 3000); }, (err) => { showError(err); throw err; }),
  install: (a) => openInstall([a.id]),
  adopt: (a) => cliFlow(`Move ${a.name} into the homelab`, 'adopt', a.id, 'Move it'),
  releaseNotes: (id) => go().ReleaseNotes(id),
  open: (url) => go().Open(url),
  page: (a) => pageOpener.open(a.id),
  startAll: (apps, progress) => groupAct(apps, 'start', progress),
  groupAct: (apps, action, progress, until) => groupAct(apps, action, progress, until),
  details: (a) => showDetails(a),
  signIn: (a) => showSignIn(a),
  // A row's own menu: what the app's page offers, from Status.
  menu: {
    open: (url) => go().Open(url),
    phone: (a) => showQR(a),
    // The app's clipboard, or the browser's on a phone.
    copy: async (text) => { if (window.runtime.ClipboardSetText) await window.runtime.ClipboardSetText(text); else await navigator.clipboard.writeText(text); },
    act: (a, action) => runAppAction(a, action),
    stopFor: (a, until) => runAppAction(a, 'stop', until),
    // Its page, scrolled to its log once it is drawn.
    logs: (a) => { pageOpener.open(a.id); requestAnimationFrame(() => document.getElementById('appLog')?.scrollIntoView({ block: 'start' })); },
    // Backups runs it, in its own panel with its progress.
    backupNow: () => { navigate('backups'); $('backupNow').click(); },
    alerts: async (a, on) => {
      try { await inTurn(`${a.name}'s alerts`, () => go().SetAppSetting(a.id, 'alerts', on)); } catch (e) { showError(e); }
      await loadStatus();
    },
    pin: async (a, on) => {
      try { await go().SetAppSetting(a.id, 'pinned', on); } catch (e) { showError(e); }
      await loadStatus();
    },
    // Send to my phone: the phones its page can go to, and the send.
    targets: (a) => targetsFor('homelab://app/' + a.id),
    send: (a, t) => sendTo(t, 'homelab://app/' + a.id, a.name),
  },
};
export function leftStatus() {
  if (!lastStatus) return;
  saveSeen(lastStatus.apps);
  seen = loadSeen();
  renderAppList(lastStatus);
}

/** The rows' actions, for the command palette. */
export const rowActions = appListActions;
/** The apps the battery saver paused, from the last Status. */
export const batteryPausedNow = () => batteryPaused;
async function groupAct(apps: api.AppStatus[], action: 'start' | 'stop' | 'restart', progress: (i: number) => void, until?: string) {
  const done: api.AppStatus[] = [];
  for (const a of apps) setPending(a.id, { action });
  // One turn for the group (job/queue.ts): each row says what it waits for meanwhile.
  await inTurn(`${actionTitle[action]} ${apps.length === 1 ? apps[0].name : `${apps.length} apps`}`, async () => {
    for (const [i, a] of apps.entries()) {
      progress(i);
      setPending(a.id, { action });
      try { await (action === 'stop' && until ? go().StopUntil(a.id, until) : go().AppAction(a.id, action)); } catch (err) {
        setPending(a.id, { action, failed: errorText(err) });
        break;
      }
      done.push(a);
    }
  }, (behind) => { for (const a of apps) setPending(a.id, { action, note: waitWords(behind) }); });
  await loadStatus();
  for (const a of apps) if (!pending[a.id]?.failed) setPending(a.id, null);
  if (action === 'stop' && done.length) offerUndo(done, until);
}

let undoing: { apps: api.AppStatus[] } | null = null;
function offerUndo(apps: api.AppStatus[], until?: string) {
  const catOf = (id: string) => catalog?.apps.find((c) => c.id === id)?.category;
  const cats = new Set(apps.map((a) => catOf(a.id)));
  const label = cats.size === 1 ? catalog?.categories.find((c) => c.id === [...cats][0])?.label : '';
  const what = apps.length === 1 ? apps[0].name : `${apps.length} ${label ? label + ' ' : ''}apps`;
  const words = `Stopped ${what}` + (until ? ' ' + stoppedWords({ since: '', until }).replace(/^Stopped /, '') : '');
  undoing = { apps };
  mountUndoNote($('undoNote'), { words, undo: undoNow, close: dropUndo });
}
function dropUndo() { undoing = null; mountUndoNote($('undoNote'), null); }
/** Undoes the last stop while its note shows (Undo, or ⌘Z); false when there is none. */
export function undoNow(): boolean {
  if (!undoing) return false;
  const { apps } = undoing;
  dropUndo();
  groupAct(apps, 'start', () => {});
  return true;
}
// An app's page (screens/apppage.ts) runs the rows' actions with its own
// buttons and follows what they do; it sets how a row opens it.
export const pageOpener = { open: (_id: string) => {} };
/** Home's DNS banner's Answer the house: AdGuard Home's page, the relay turning on (apppage.ts sets it). */
export const dnsRelayer = { answer: () => {} };
export const appActions = { act: (a: api.AppStatus, action: string) => appListActions.act(a, action), stopFor: (a: api.AppStatus, until: string) => runAppAction(a, 'stop', until), phone: showQR, signIn: showSignIn, update: showUpdate, details: (a: api.AppStatus) => showDetails(a) };
/** The apps stopped on purpose, from the last Status. */
export const heldNow = () => held;
export const pendingOf = (id: string): Pending | undefined => pending[id];
export const appsBusyNow = () => appsBusy;
const rowWatchers: (() => void)[] = [];
/** Calls fn when a row's action starts, ends, or fails. */
export function watchRows(fn: () => void) { rowWatchers.push(fn); }
let appList: AppListProps | null = null;
const appsBusy = false;
// A click answers at once: the row says what it is doing ("Starting…")
// until Status confirms it, or goes back as it was and says why it failed.
const pending: Record<string, Pending> = {};
function setPending(id: string, p: Pending | null) {
  if (p) pending[id] = p; else delete pending[id];
  if (appList) mountAppList($('statusRows'), (appList = { ...appList, pending: { ...pending } }));
  rowWatchers.forEach((fn) => fn());
}

// Open on a phone: the app's address as a QR code for the phone's camera.
async function showQR(a) {
  if (sheetBusy()) return;
  const panel = $('cliPanel'), url = 'https://' + a.address;
  if (cliStop) cliStop();
  let img;
  try { img = await go().QR(url); } catch (e) { return showError(e); }
  panel.hidden = false;
  $('cliTitle').textContent = `Open ${a.name} on a phone`;
  $('cliLog').hidden = true;
  mountSheet($('cliActions'), vnode(PhoneCode, { url, img, tailnet: /\.ts\.net(:|$)/.test(a.address), phoneApp: catalog?.apps.find((c) => c.id === a.id)?.phone, close: closeCli }));
  panel.scrollIntoView({ block: 'nearest' });
}
// Closes the command sheet, its log ready for the next command.
function closeCli() { $('cliPanel').hidden = true; $('cliLog').hidden = false; }
function cliButtons(buttons: SheetButton[]) {
  const row = $('cliActions'), had = row.contains(document.activeElement);
  mountSheet(row, vnode(Buttons, { buttons, key: buttons.map((b) => b.label).join('|') }));
  if (had && !row.contains(document.activeElement)) (row.querySelector('button') || $('cliPanel')).focus();
}
// A command running in the sheet can be hidden: it carries on, its bar in
// the sidebar (job/Background.tsx), and the sheet comes back from there.
const hideButton: SheetButton = { label: 'Hide', title: 'It carries on, its bar in the sidebar', onClick: () => { bgHide(); $('cliPanel').hidden = true; } };
const runInSheet = (title: string) => bgStart(title, () => { $('cliPanel').hidden = false; });
// While one runs, nothing else takes the sheet (its log and bar are the
// running one's): it says to wait instead.
const sheetBusy = waitForBg;

async function showSignIn(a: api.AppStatus) {
  if (sheetBusy()) return;
  const panel = $('cliPanel');
  if (cliStop) cliStop();
  const entry = catalog?.apps.find((x) => x.id === a.id);
  const wanted = [...(entry?.login || []), ...(entry?.keys || []), ...(entry?.recovery || [])];
  let list: settings.Setting[] = [];
  if (wanted.length) { try { list = settingList(await go().Settings()); } catch (e) { return showError(e); } }
  let keptNow: Record<string, boolean> = {};
  try { keptNow = (await go().Kept()) || {}; } catch { /* no ticks shown */ }
  // Saved in the password manager, by name: the dot on its ⚙ follows.
  const keep = (name: string) => async (on: boolean) => { await go().MarkKept(name, on); keptNow[name] = on; refreshUnkept(); };
  const byKey = Object.fromEntries(list.map((s) => [s.key, s]));
  const plain = async (text: string) => { if (window.runtime.ClipboardSetText) await window.runtime.ClipboardSetText(text); else await navigator.clipboard.writeText(text); };
  const label = (k: string) => (/PASSWORD$/.test(k) ? 'Password' : /EMAIL$/.test(k) ? 'Email' : /USER$/.test(k) ? 'User name' : settingLabel(k));
  // A label two keys in one group would share ("Password" twice) gives way to each key's own name.
  const row = (k: string, _: number, group: string[]): SignInRow => {
    const s = byKey[k] || ({} as settings.Setting);
    const shared = group.filter((o) => label(o) === label(k)).length > 1;
    return { label: shared ? settingLabel(k) : label(k), shown: s.secret ? (s.set ? '••••••••' : 'not set') : (s.value || 'not set'),
      copy: s.set ? (s.secret ? () => go().CopySetting(k) : () => plain(s.value)) : undefined,
      ...(s.secret && s.set ? { kept: !!keptNow[k], keep: keep(k) } : {}) };
  };
  const groups: SignInGroup[] = [];
  if (entry?.login?.length) groups.push({ title: 'Sign in', rows: entry.login.map(row) });
  const paste = (entry?.keys || []).map(row);
  if (entry?.keyFile) paste.unshift({ label: 'API key', shown: '••••••••', copy: () => go().CopyAppKey(a.id), kept: !!keptNow['app:' + a.id], keep: keep('app:' + a.id) });
  if (paste.length) groups.push({ title: 'Paste into another app', rows: paste });
  if (entry?.recovery?.length) groups.push({ title: 'Keep safe', note: 'Without this the backups can’t be opened.', rows: entry.recovery.map(row) });
  const url = a.address ? 'https://' + a.address : a.url || '';
  panel.hidden = false;
  $('cliTitle').textContent = `${a.name}: sign-in details`;
  $('cliLog').textContent = '';
  $('cliLog').hidden = true;
  mountSheet($('cliActions'), vnode(SignIns, {
    address: url ? { label: 'Address', shown: url.replace(/^https?:\/\//, ''), copy: () => plain(url) } : undefined,
    groups,
    empty: groups.length ? undefined : 'Nothing to sign in with here: the app asks you to make a login the first time you open it, or needs none.',
    close: closeCli,
  }));
  panel.scrollIntoView({ block: 'nearest' });
}

const actionTitle = { start: 'Starting', stop: 'Stopping', restart: 'Restarting', update: 'Updating', rollback: 'Rolling back' };
const quiet = new Set(['start', 'stop', 'restart']);
const lastLog: Record<string, string> = {}; // each app's last command's output, for Details
const downloading = /\b(Pulling|Downloading|Download complete|Extracting|Pull complete)\b/;
async function runAppAction(a, action, until?: string) {
  if (quiet.has(action)) return runQuietly(a, action, until);
  if (sheetBusy()) return;
  const panel = $('cliPanel'), log = $('cliLog');
  log.hidden = false;
  if (cliStop) cliStop();
  panel.hidden = false;
  $('cliTitle').textContent = `${actionTitle[action]} ${a.name}…`;
  log.textContent = '';
  clearJob('cli');
  const title = `${actionTitle[action]} ${a.name}`;
  runInSheet(title);
  cliButtons([hideButton]);
  setPending(a.id, { action });
  panel.scrollIntoView({ block: 'nearest' });
  let failed = '';
  // In its turn (job/queue.ts): the bar and log are its own only then.
  await inTurn(title, async () => {
    setPending(a.id, { action });
    startJob('cli');
    const off = window.runtime.EventsOn('cli:log', (line) => { log.textContent += line + '\n'; log.scrollTop = log.scrollHeight; });
    try { await (until ? go().StopUntil(a.id, until) : go().AppAction(a.id, action)); } catch (e) { failed = errorText(e); showError(e); } finally {
      if (typeof off === 'function') off();
      cliProgress(failed ? 'failed' : 'done');
      bgEnd(!!failed);
    }
  }, (behind) => { setPending(a.id, { action, note: waitWords(behind) }); log.textContent = waitWords(behind) + '…\n'; bgProgress(0, waitWords(behind)); });
  // A failure puts the row back at once, saying why; a success waits for
  // the runtime to confirm it.
  if (failed) setPending(a.id, { action, failed });
  if (!failed && action === 'stop') offerUndo([a], until);
  $('cliTitle').textContent = failed ? `${actionTitle[action]} ${a.name} failed` : `${a.name}: ${action} done`;
  cliButtons([{ label: 'Close', onClick: () => { panel.hidden = true; } }]);
  await loadStatus();
  if (!failed) setPending(a.id, null);
}

async function runQuietly(a, action, until?: string) {
  let log = `$ homelab ${action} ${a.id}${until ? ' --until ' + until : ''}\n`;
  setPending(a.id, { action });
  let failed = '';
  // In its turn (job/queue.ts): the row says what it waits for meanwhile.
  await inTurn(`${actionTitle[action]} ${a.name}`, async () => {
    setPending(a.id, { action });
    const off = window.runtime.EventsOn('cli:log', (line: string) => {
      log += line + '\n';
      // An image coming down before the app can start: said in place of "Starting…".
      if (downloading.test(line) && !pending[a.id]?.note) setPending(a.id, { action, note: 'Downloading the app…' });
    });
    try { await (until ? go().StopUntil(a.id, until) : go().AppAction(a.id, action)); } catch (e) { failed = errorText(e); } finally {
      if (typeof off === 'function') off();
    }
  }, (behind) => setPending(a.id, { action, note: waitWords(behind) }));
  lastLog[a.id] = log;
  // A failure puts the row back at once, saying why, with Details; a
  // success waits for the runtime to confirm it.
  if (failed) setPending(a.id, { action, failed, log: true });
  if (!failed && action === 'stop') offerUndo([a], until);
  await loadStatus();
  if (!failed) setPending(a.id, null);
}

// Details: the last command's output for an app, in the command sheet.
function showDetails(a) {
  if (sheetBusy()) return;
  const panel = $('cliPanel'), log = $('cliLog');
  if (cliStop) cliStop();
  panel.hidden = false;
  $('cliTitle').textContent = `${a.name}: what happened`;
  log.hidden = false;
  log.textContent = lastLog[a.id] || 'Nothing was kept.';
  cliButtons([{ label: 'Close', onClick: () => { panel.hidden = true; } }]);
  panel.scrollIntoView({ block: 'nearest' });
}

// Update: what it brings first (its newer releases' notes), then Update
// runs it in the same panel.
function showUpdate(a) {
  if (sheetBusy()) return;
  const panel = $('cliPanel');
  if (cliStop) cliStop();
  panel.hidden = false;
  $('cliTitle').textContent = `Update ${a.name}`;
  $('cliLog').hidden = true;
  cliProgress(null);
  mountSheet($('cliActions'), vnode(ReleaseNotes, {
    key: a.id,
    name: a.name,
    load: () => go().ReleaseNotes(a.id),
    onUpdate: () => runAppAction(a, 'update'),
    onCancel: closeCli,
    open: (url) => go().Open(url),
  }));
  panel.scrollIntoView({ block: 'nearest' });
}

mountSheets($('sheets'), () => { if (missed) refreshStatus(); });

let cliStop = null; // the open flow's log listener
export async function cliFlow(title, action, target, confirmLabel, plain = false) {
  if (sheetBusy()) return;
  const panel = $('cliPanel'), log = $('cliLog'), plan = $('cliPlan'), details = $('cliDetails') as HTMLDetailsElement;
  log.hidden = false;
  plan.textContent = '';
  plan.hidden = !plain;
  details.open = !plain;
  if (cliStop) cliStop();
  panel.hidden = false;
  $('cliTitle').textContent = title;
  log.textContent = '';
  clearJob('cli');
  // Its preview and its run each take their turn (job/queue.ts): the log
  // is the command's own only then. Cancel while it waits drops it.
  let off: any = null, cancelled = false;
  const listen = () => {
    // The CLI's "run again with --apply" is the confirm button here.
    off = window.runtime.EventsOn('cli:log', (line) => {
      if (/^Preview only: nothing was changed/.test(line.trim())) return;
      log.textContent += line + '\n';
      log.scrollTop = log.scrollHeight;
      // The plan in plain words: not the command, nor a terminal's marks; once
      // it runs, only what it says it did (Updated: …, Already up to date: …).
      const said = line.trim();
      if (plain && said && !/^[$→✓•✗]/.test(said) && (!plan.hidden || /^(Updated|Already up to date):/.test(said))) plan.textContent += said + '\n';
    });
  };
  const unlisten = () => { if (typeof off === 'function') off(); off = null; };
  const stop = () => { cancelled = true; unlisten(); if (cliStop === stop) cliStop = null; };
  cliStop = stop;
  cliButtons([{ label: 'Cancel', onClick: () => { stop(); panel.hidden = true; } }]);
  try {
    await inTurn(title, async () => {
      if (cancelled) return;
      log.textContent = '';
      startJob('cli');
      if (plain) details.open = false; // a job opens it; the plan's words say it here
      listen();
      try { await go().Homelab(action, target, false); } finally { unlisten(); }
    }, (behind) => { log.textContent = waitWords(behind) + ', then this shows what it would do…\n'; });
  } catch (e) {
    showError(e);
    stop();
    return;
  }
  if (cancelled) return;
  cliButtons([
    { label: confirmLabel, primary: true, onClick: async () => {
      log.textContent += '\n';
      // Running: the plan's words give way to the job's rows and its log.
      plan.hidden = true;
      plan.textContent = '';
      details.open = true;
      runInSheet(title);
      cliButtons([hideButton]);
      let failed = false;
      try {
        await inTurn(title, async () => {
          startJob('cli');
          listen();
          try { await go().Homelab(action, target, true); } catch (err) { failed = true; throw err; } finally {
            unlisten();
            cliProgress(failed ? 'failed' : 'done');
            bgEnd(failed);
          }
        }, (behind) => { log.textContent += waitWords(behind) + '…\n'; bgProgress(0, waitWords(behind)); });
      } catch (err) { showError(err); }
      stop();
      // Done: what changed, in words, above the rows.
      if (plain && plan.textContent) plan.hidden = false;
      cliButtons([{ label: 'Close', onClick: () => { panel.hidden = true; } }]);
      loadStatus();
    } },
    { label: 'Cancel', onClick: () => { stop(); panel.hidden = true; } },
  ]);
}
$('cleanup').onclick = () => cliFlow('Remove old containers whose apps now run in the homelab', 'cleanup', '', 'Remove them');
$('fixIt').onclick = () => cliFlow('Fix it', 'fix', '', 'Fix these');
$('updateAll').onclick = () => cliFlow('Update all apps now', 'update-all', '', 'Update them', true);
// Pause updates, beside Update apps (in More…): it says what it will do, as the nightly updates stand now.
$('pauseUpdates').onclick = async () => {
  closeMenu();
  const paused = !!lastStatus?.updates?.paused;
  try { await go().SetUpdatesPaused(!paused); } catch (err) { showError(err); }
  await loadStatus();
};
function labelPause(st: api.Status) { $('pauseUpdates').textContent = st.updates?.paused ? 'Resume updates' : 'Pause updates'; }

const menuItems = () => ([...$('statusMenu').querySelectorAll('[role=menuitem]')] as HTMLButtonElement[]).filter((b) => !b.hidden && !b.disabled);
function closeMenu() { $('statusMenu').hidden = true; $('statusMore').setAttribute('aria-expanded', 'false'); }
function openMenu(at?: 'first' | 'last') {
  $('statusMenu').hidden = false;
  $('statusMore').setAttribute('aria-expanded', 'true');
  fitMenu($('statusMenu'), $('statusMore'));
  const items = menuItems();
  if (at && items.length) items[at === 'first' ? 0 : items.length - 1].focus();
}
$('statusMore').onclick = (e) => {
  e.stopPropagation();
  // A click from the keyboard (Enter, Space) has no pointer: it opens on the first item.
  if ($('statusMenu').hidden) openMenu(e.detail === 0 ? 'first' : undefined); else closeMenu();
};
$('statusMore').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(e.key === 'ArrowDown' ? 'first' : 'last'); }
});
$('statusMenu').addEventListener('keydown', (e) => {
  const items = menuItems(), at = items.indexOf(document.activeElement as HTMLButtonElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
  if (to === undefined || !items.length) return;
  e.preventDefault();
  items[(to + items.length) % items.length].focus();
});
$('statusMenu').addEventListener('click', closeMenu);
document.addEventListener('click', (e) => { if (!$('statusMenu').hidden && !(e.target as Element).closest('.menuwrap')) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('statusMenu').hidden) return;
  const inside = $('statusMenu').contains(document.activeElement);
  closeMenu();
  if (inside) $('statusMore').focus();
});
// The focus moving on (Tab, or a click elsewhere) closes it; the window
// losing the focus to another app does not.
$('statusMore').closest('.menuwrap')!.addEventListener('focusout', () => setTimeout(() => {
  if (!$('statusMenu').hidden && document.hasFocus() && !$('statusMore').closest('.menuwrap')!.contains(document.activeElement)) closeMenu();
}));
let missed = false; // a change came while a sheet was open
export function refreshStatus(c?: engine.Change) {
  const behind = document.documentElement.classList.contains('sheet-open');
  missed = behind;
  if (c?.status && !behind) { statusData.set(c.status); return; }
  if ($('status').classList.contains('active') && !behind) loadStatus(); else statusData.stale();
}
setInterval(refreshStatus, 60000);

// On the phone: a diagnostics report to share (Mail, Messages) with a helper.
$('phoneReport').onclick = async (e) => {
  const btn = e.target;
  btn.disabled = true;
  btn.textContent = 'Making the report…';
  try {
    const r = await go().Report();
    const file = new File([r.text], 'homelab-report.txt', { type: 'text/plain' });
    const text = 'My homelab needs a look. The report has every password and token removed.';
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Homelab report', text });
    } else {
      const a = $('reportDownload');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      if (r.helper) location.href = 'mailto:' + encodeURIComponent(r.helper) + '?subject=' + encodeURIComponent('Homelab report') + '&body=' + encodeURIComponent(text + ' The file is attached.');
    }
  } catch (err) { if (err && err.name !== 'AbortError') showError(err); }
  btn.disabled = false;
  btn.textContent = 'Send a report';
};
