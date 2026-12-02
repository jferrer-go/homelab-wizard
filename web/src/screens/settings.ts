// Settings: .env as a form in pages, with Appearance, People, and Phones
// beside it.
import { inTurn, waitWords } from '../job/queue';
import { type FormActions, formProblem, type FormProps, mountForm, type Page as FormPage, shown as shownSettings, type View as FormView } from '../settings/Form';
import { mountGeneral } from '../settings/General';
import { mountPeople, type PeopleActions, type PeopleProps } from '../settings/People';
import { mountPhones, type PhonesActions } from '../settings/Phones';
import { mountTailnetDevices } from '../settings/TailnetDevices';
import { mountAlertHistory } from '../settings/AlertHistory';
import { mountUninstall, type UninstallActions } from '../settings/Uninstall';
import { store } from '../store';
import { mountNav, mountPagePicker, type NavGroup } from '../settings/Nav';
import { hostData, lastSteps, renderAppearance, stepsData } from './setup';
import { catalog, openInstall } from './choose';
import { keepsTabs, tabChanged } from '../tabs';
import { machineHealth, moreItems, statusById, watchOutside } from './status';
import { backupsData, jobsData } from './backups';
import { machineSections, moreSection } from './machinesettings';
import { mountMachineSettings } from '../settings/MachineSettings';
import { navigate, show } from '../app';
import { $, $1, errorText, go, onPhone, showError, thisMachine } from '../core';

export const changed: Record<string, string> = {};
let testable: Set<string> | null = null;

// The General page's lists (settings/General.tsx), as Phones and People last read them.
let lastPhones: companion.Phone[] | null = null;
let lastPeople: people.Person[] | null = null;
/** What the web page's General says changed (the verdict, the backups, the version). */
export function generalChanged() { if (onPhone() && $('settings').classList.contains('active')) renderGeneral(); }
function renderGeneral() {
  const el = document.getElementById('generalCard');
  if (!el) return;
  const searching = !!($('settingsSearch') as HTMLInputElement).value.trim();
  if (onPhone()) {
    const m = machineHealth(), more = moreItems(), on = (!!m || more.length > 0) && !searching && (settingsPage === 'General' || !form);
    el.classList.toggle('offpage', !on);
    // Read for this page only while it shows.
    if (on && $('settings').classList.contains('active')) { backupsData.fresh(10 * 60000); jobsData.fresh(10 * 60000); }
    mountMachineSettings(el, on ? {
      name: m ? m.health.machine.name : 'This machine',
      // Without a verdict, at least the way to the other pages.
      sections: !m ? [moreSection(more)] : machineSections({ ...m, more, version: hostData.value?.i.version, zone: settingsData.value?.find((x) => x.key === 'TZ')?.value, backups: backupsData.value, jobs: jobsData.value, openZone: () => showSettings(['TZ']), watch: document.documentElement.classList.contains('can-change') ? watchOutside : undefined }),
    } : null);
    return;
  }
  const showing = !searching && settingsPage === 'General';
  el.classList.toggle('offpage', !showing);
  const values = Object.fromEntries((settingsData.value || []).map((x) => [x.key, x.value]));
  mountGeneral(el, showing ? {
    people: lastPeople, phones: lastPhones, values, machine: thisMachine,
    open: (page) => {
      // Advanced: each app's own settings, the first of them in the list on the left.
      const apps = navGroups.find((g) => g.head === 'Advanced')?.items || [];
      const first = (x: (typeof apps)[number] | undefined): string => (!x ? thisMachine : typeof x === 'string' ? x : x.pages[0] || thisMachine);
      pickSettingsPage(page === 'Advanced' ? first(apps[0]) : page);
    },
    set: async (key, value) => { try { await go().SaveSettings({ [key]: value }); } catch (e) { showError(e); } settingsData.load(); },
    pauseUpdates: async (paused) => { try { await go().SetUpdatesPaused(paused); } catch (e) { showError(e); } settingsData.load(); },
  } : null);
}

// Phones: the ones paired with the phone companion (homelab serve), and a
// one-time code with its QR code to pair another.
async function loadPhones() {
  const card = $('phonesCard');
  let phones: companion.Phone[];
  try { phones = await go().Phones(); } catch { card.hidden = true; return; }
  lastPhones = phones || [];
  renderGeneral();
  card.hidden = false;
  mountPhones(card, { phones: phones || [], on: phonesActions });
}
// Devices on your tailnet (Phones' page): Tailscale's own list; hidden
// while Tailscale is not running here.
async function loadTailnet() {
  const card = $('tailnetCard');
  let devices: tailnet.Device[];
  try { devices = await go().TailnetDevices(); } catch { card.hidden = true; return; }
  card.hidden = !devices?.length;
  mountTailnetDevices(card, { devices: devices || [], open: (url) => { Promise.resolve(go().Open(url)).catch(showError); } });
}

// Alerts sent (Alerts' page): every alert the computer kept, with Snooze… on one whose check still fails, by
// the watchdog's last run. Read when the page opens, and again after a snooze.
let alertsRead = 0;
async function loadAlertHistory(force = false) {
  if (settingsPage !== 'Alerts' || (!force && Date.now() - alertsRead < 30000)) return;
  alertsRead = Date.now();
  const card = $('alertHistoryCard');
  const [log, watch] = await Promise.all([
    Promise.resolve(go().AlertLog()).then((a) => ({ a: a || [], err: '' }), (e) => ({ a: null, err: String(e?.message || e) })),
    Promise.resolve(go().Watchdog()).catch(() => null),
  ]);
  mountAlertHistory(card, {
    alerts: log.a, problem: log.err, watch,
    snooze: async (check, hours) => { try { await go().SnoozeCheck(check, hours); } catch (e) { showError(e); } loadAlertHistory(true); },
  });
}

const phonesActions: PhonesActions = {
  setCanChange: async (id, can) => { try { await go().SetPhoneCanChange(id, can); } catch (e) { showError(e); } loadPhones(); },
  remove: async (id) => { try { await go().RemovePhone(id); } catch (e) { showError(e); } loadPhones(); },
  setFinances: async (id, level) => { try { await go().SetPhoneFinances(id, level); } catch (e) { showError(e); } loadPhones(); },
  setUntil: async (id, hours) => { try { await go().SetPhoneUntil(id, hours); } catch (e) { showError(e); } loadPhones(); },
  pair: async (name, can, finances) => { try { return await go().PairPhone(name, can, finances); } catch (e) { showError(e); throw e; } },
  reload: () => loadPhones(),
};

// People: the household, each with a Pocket ID sign-in and a welcome page
// (homelab person). Adding someone needs Pocket ID running.
/** An app the household signs in to and uses (Settings › People, an app's page): one with a page of its own, not the homelab's machinery. */
export const usedByPeople = (a: api.AppStatus, entry?: api.App) => !!(a.address || a.url) && a.id !== 'homepage' && entry?.kind !== 'helper'
  && (!['network', 'system', 'security'].includes(entry?.category || '') || a.id === 'vaultwarden');
let peopleView: PeopleProps | null = null;
let peopleLog = '';
let justAdded: PeopleProps['justAdded'];
function renderPeople() {
  if (peopleView) mountPeople($('peopleCard'), { ...peopleView, log: peopleLog, justAdded });
}
async function loadPeople() {
  const card = $('peopleCard');
  let list: people.Person[], st: api.Status;
  try { [list, st] = await Promise.all([go().People(), go().Status()]); } catch { card.hidden = true; return; }
  lastPeople = list || [];
  renderGeneral();
  // Who keeps their Finances private: the fact and the day, nothing more (a computer from before: none).
  const privateFinances = await go().PrivateFinances().catch(() => ({}));
  card.hidden = false;
  const catOf = Object.fromEntries((catalog?.apps || []).map((x) => [x.id, x]));
  const personal = st.apps.filter((a) => a.state === 'running' && usedByPeople(a, catOf[a.id]));
  peopleLog = '';
  peopleView = { people: list || [], pocket: st.apps.some((a) => a.id === 'pocket-id' && a.state === 'running'), apps: personal.map((a) => ({ id: a.id, name: a.name })), log: '', on: peopleActions, privateFinances };
  renderPeople();
}
const peopleActions: PeopleActions = {
  act: async (action, who, mail = '', apps = []) => {
    peopleLog = '';
    renderPeople();
    let ok = true;
    // In its turn (job/queue.ts): the log says what it waits for meanwhile.
    await inTurn(`${action === 'add' ? 'Adding' : action === 'remove' ? 'Removing' : 'Changing'} ${who}`, async () => {
      peopleLog = '';
      const off = window.runtime.EventsOn('cli:log', (line) => { peopleLog += line + '\n'; renderPeople(); });
      try { await go().PersonAction(action, who, mail, apps); } catch (e) { ok = false; showError(e); } finally { if (typeof off === 'function') off(); }
    }, (behind) => { peopleLog = `${waitWords(behind)}…\n`; renderPeople(); });
    return ok;
  },
  openWelcome: (username) => { go().OpenWelcome(username).catch(showError); },
  openSheet: (username) => { go().OpenSheet(username).catch(showError); },
  installPocket: () => openInstall(['pocket-id']),
  // Said on the screen, with ways to hand them their welcome page, rather than opened by itself.
  added: async (name) => {
    const added = (await go().People()).find((p) => p.name === name);
    justAdded = added ? { name: added.name, username: added.username } : undefined;
    await loadPeople();
  },
  doneAdding: () => { justAdded = undefined; renderPeople(); },
  reload: () => loadPeople(),
};

// This machine › Take the homelab off this machine (homelab uninstall).
const uninstallActions: UninstallActions = {
  plan: async (o) => { try { return await go().UninstallPlan(o); } catch (e) { showError(e); throw e; } },
  run: async (o, onLine) => {
    try {
      await inTurn('Taking the homelab off this machine', async () => {
        const off = window.runtime.EventsOn('cli:log', onLine);
        try { await go().Uninstall(o); } finally { if (typeof off === 'function') off(); }
      }, (behind) => onLine(`${waitWords(behind)}…`));
    } catch (e) { showError(e); throw e; }
  },
};
// On the computer only: a phone or the web page never takes the homelab off, nor deletes its data or backups
// (the owner, Nov 27, 2026), and the web page has no such method to call.
if (!onPhone()) mountUninstall($('uninstallCard'), { machine: thisMachine, on: uninstallActions });

// Settings as last read (store.ts), with Phones and People beside them.
// The settings marked (focus) are a Setup step's, asked for from there.
let settingsFocus: string[] = [];
export const settingsData = store(async () => {
  if (onPhone()) {
    loadPhones();
    loadTailnet();
    loadPeople();
    const tests = testable ? null : go().SettingTests().catch(() => []);
    const r = (await go().Settings()) as unknown as { settings?: settings.Setting[]; computerOnly?: string[] } | settings.Setting[];
    if (tests) testable = new Set(await tests);
    return phoneSettings(r);
  }
  loadPhones();
  loadTailnet();
  loadPeople();
  // Which settings have a Test, asked once, beside the settings.
  const tests = testable ? null : go().SettingTests().catch(() => []);
  const list = await go().Settings();
  if (tests) testable = new Set(await tests);
  return list;
});
settingsData.watch(() => {
  if (settingsData.error) { form = null; formProblem($('settingsForm'), String(settingsData.error)); renderGeneral(); return; }
  drawSettings(true, true);
});
/** What a phone's page lists: not a secret, and not one the computer keeps to itself. */
export function phoneSettings(r: { settings?: settings.Setting[]; computerOnly?: string[] } | settings.Setting[]): settings.Setting[] {
  const list = Array.isArray(r) ? r : r.settings || [];
  const keep = new Set(Array.isArray(r) ? [] : r.computerOnly || []);
  return list.filter((s) => !s.secret && !keep.has(s.key));
}

export function loadSettings(focus: string[] = []) {
  settingsFocus = focus;
  return settingsData.load();
}

export function drawSettings(afresh: boolean, scroll: boolean) {
  renderAppearance();
  const list = settingsData.value!, focus = settingsFocus;
  if (afresh) {
    for (const k of Object.keys(changed)) delete changed[k];
    markChanged();
    formVersion++;
  }
  const checks: Record<string, setup.Step> = {};
  for (const s of lastSteps) for (const k of s.settings || []) checks[k] = s;
  const pages: FormPage[] = settingsPages(list);
  const wanted = new Set([...everyday, ...(catalog?.apps || []).flatMap((a) => a.inputs || []), ...Object.keys(checks), ...focus]);
  everydayCount = list.filter((s) => wanted.has(s.key)).length;
  moreCount = list.length - everydayCount;
  if (focus.length) settingsPage = pages.find((pg) => pg.items.some((s) => s.key === focus[0]))?.name || settingsPage;
  if (!settingsPage && (!onPhone() || machineHealth())) settingsPage = 'General';
  if (!pages.some((pg) => pg.name === settingsPage) && !extraPages.includes(settingsPage)) settingsPage = pages[0]?.name || '';
  form = { pages, wanted, focus, checks, testable: testable!, label: settingLabel, view: settingsView(), on: formActions,
    phone: onPhone(), readOnly: onPhone() && !document.documentElement.classList.contains('can-change') };
  renderSettingsNav(pages);
  filterSettings();
  if (scroll && focus.length) document.getElementById('setting-' + focus[0])?.scrollIntoView({ block: 'center' });
}

// The other settings each test reads (setup.Tester).
const testReads: Record<string, string[]> = {
  CLOUDFLARE_API_TOKEN: ['HOMELAB_DOMAIN'],
  TUNNEL_TOKEN: ['CLOUDFLARE_API_TOKEN'],
  ADGUARD_USER: ['ADGUARD_PASSWORD'], ADGUARD_PASSWORD: ['ADGUARD_USER'],
  NPM_API_EMAIL: ['NPM_API_PASSWORD'], NPM_API_PASSWORD: ['NPM_API_EMAIL'],
};

// The form as last read, and its version: a new one drops what was typed.
export let form: FormProps | null = null;
let formVersion = 0;
const settingsView = (): FormView => ({ query: $('settingsSearch').value, page: settingsPage, showAll: settingsShowAll });
const isSecret = (key: string) => !!form?.pages.some((pg) => pg.items.some((s) => s.key === key && s.secret));
const formActions: FormActions = {
  edited: (edits) => {
    for (const k of Object.keys(changed)) delete changed[k];
    Object.assign(changed, edits);
    markChanged();
  },
  // The test checks the saved values, so a value just typed is saved
  // first, with the ones its test reads too (the Domain for the token).
  test: async (key, pending) => {
    let used = false;
    const save = {};
    for (const k of testReads[key] || []) if (k in changed && !(isSecret(k) && changed[k] === '')) save[k] = changed[k];
    if (pending !== undefined) {
      if (!(isSecret(key) && pending === '')) save[key] = pending;
      used = true;
    }
    if (Object.keys(save).length) {
      try { await go().SaveSettings(save); } catch (e) { return { result: { tone: 'bad', text: errorText(e) }, used: false }; }
    }
    try {
      const r = await go().TestSetting(key);
      return { result: { tone: r.ok ? 'ok' : 'bad', text: (r.ok ? '✓ ' : '✗ ') + r.message }, used };
    } catch (e) {
      return { result: { tone: 'bad', text: errorText(e) }, used };
    }
  },
  copy: async (key) => {
    try {
      await go().CopySetting(key);
      return { tone: 'ok', text: '✓ Copied. Paste it into Proton Pass; the clipboard clears in 90 seconds.' };
    } catch (e) {
      return { tone: 'bad', text: errorText(e) };
    }
  },
  choose: async (key) => { try { return (await go().ChooseFolder(key)) || ''; } catch (e) { showError(e); return ''; } },
};

// The page Settings shows; People and Phones are pages of their own.
let settingsPage = '';
const extraPages = ['General', 'Appearance', 'People', 'Phones'];

const keyPage: Record<string, string> = Object.fromEntries(['UPDATES_PAUSED', 'WATCHTOWER_SCHEDULE', 'AUTO_ROLLBACK', 'AUTO_HEAL', 'UPDATE_CHANNEL', 'UPDATE_COPY_LIMIT', 'UPDATES_HELD']
  .map((k) => [k, 'Automatic care']));
// Tidy Up's section is Library's page: the sidebar's name for it (the owner, Nov 28).
const renamedSections: Record<string, string> = { Notifications: 'Alerts', Domain: 'Reaching the apps', 'Tidy Up': 'Library' };

function settingsPages(list) {
  const norm = (t) => t.toUpperCase().replace(/[^A-Z0-9]+/g, '_') + '_';
  const apps = (catalog?.apps || []).map((a) => ({ name: a.name, inputs: new Set(a.inputs || []), helper: a.kind === 'helper', stack: a.stack,
    prefixes: [[norm(a.id), 0], [norm(a.name), 2], [norm(a.id.split('-')[0]), 1]] as [string, number][] }));
  // A helper's settings (its database) go on the page of the app it serves.
  const main = (a) => (a && a.helper && a.stack && apps.find((b) => !b.helper && b.stack === a.stack)) || a;
  const appOf = (key) => main(findApp(key));
  const findApp = (key) => {
    const own = apps.find((a) => a.inputs.has(key));
    if (own) return own;
    let best = null, score = 0;
    for (const a of apps) {
      for (const [p, bonus] of a.prefixes) {
        const sc = key.startsWith(p) ? p.length * 10 + bonus + (a.helper ? 0 : 3) : 0;
        if (sc > score) { best = a; score = sc; }
      }
    }
    return best;
  };
  const perApp = (name) => /^App (ports|settings)/.test(name);
  const general = [], byApp = new Map();
  const page = (name, kind) => {
    if (kind === 'general') {
      let p = general.find((g) => g.name === name);
      if (!p) general.push(p = { name, kind, items: [] });
      return p;
    }
    const known = [...byApp.keys()].find((n) => n === name || n.startsWith(name + ' '));
    if (!byApp.has(known || name)) byApp.set(name, { name, kind, items: [] });
    return byApp.get(known || name);
  };
  for (const s of list) {
    if (!perApp(s.section)) {
      const isApp = apps.some((a) => s.section === a.name || s.section.startsWith(a.name + ' '));
      page(keyPage[s.key] || renamedSections[s.section] || (s.section === 'This Mac' ? thisMachine : s.section), isApp ? 'app' : 'general').items.push(s);
      continue;
    }
    const a = appOf(s.key);
    page(a ? a.name : 'Other apps', 'app').items.push(s);
  }
  const appPages = [...byApp.values()].sort((a, b) => Number(a.name === 'Other apps') - Number(b.name === 'Other apps') || a.name.localeCompare(b.name));
  return [...general, ...appPages];
}

const pageGroups: [string, string[]][] = [
  ['', ['Setup', 'General', 'People', 'Phones', 'Automatic care', 'Alerts', 'Reaching the apps']],
  [thisMachine, [thisMachine, 'Storage', 'Appearance', 'Library']],
];
let navGroups: NavGroup[] = [];
function renderSettingsNav(pages) {
  const installed = (name) => Object.values(statusById || {}).some((a) => a.name === name && a.state !== 'missing');
  // Appearance is the computer's own window: on the web page, People and Phones.
  const general = [...pages.filter((p) => p.kind === 'general').map((p) => p.name), ...(onPhone() ? [...(machineHealth() ? ['General'] : []), 'People', 'Phones'] : [setupPage, ...extraPages])];
  const apps = pages.filter((p) => p.kind === 'app');
  const known = Object.keys(statusById || {}).length > 0;
  const mine = known ? apps.filter((p) => installed(p.name) || p.name === 'Other apps') : apps;
  const others = known ? apps.filter((p) => !mine.includes(p)) : [];
  const groups: NavGroup[] = pageGroups.map(([head, names]) => ({ head, items: names.filter((n) => general.includes(n)) }));
  const named = new Set(pageGroups.flatMap(([, names]) => names));
  groups[1].items.push(...general.filter((n) => !named.has(n)));
  // An app page's category: its app's (a page named for an app, or for an
  // app and its helpers, as "Nginx Proxy Manager and CrowdSec").
  const cats = catalog?.categories || [];
  const catOf = (name) => (catalog?.apps || []).find((a) => a.kind !== 'helper' && (name === a.name || name.startsWith(a.name + ' ')))?.category || '';
  const folds = cats.map((c) => ({ label: c.label, pages: mine.filter((p) => p.name !== 'Other apps' && catOf(p.name) === c.id).map((p) => p.name) }))
    .filter((f) => f.pages.length);
  const loose = mine.filter((p) => p.name !== 'Other apps' && !cats.some((c) => c.id === catOf(p.name))).map((p) => p.name);
  const other = mine.some((p) => p.name === 'Other apps') ? ['Other apps'] : [];
  navGroups = [...groups,
    { head: 'Advanced', items: [...loose, ...folds, ...other, ...(others.length ? [{ label: "Apps you don't have", pages: others.map((p) => p.name) }] : [])] }];
}
// Setup is a page of Settings on the computer (the owner, Nov 28): its own screen still, with Settings lit in the
// sidebar and Setup in Settings' list while it shows, as Backups is part of Home.
const setupPage = 'Setup';
const onSetup = () => !!$('setup')?.classList.contains('active');
function pickSettingsPage(name) {
  if (name === setupPage) { show('setup'); return; }
  if (onSetup()) show('settings');
  settingsPage = name;
  $('settingsSearch').value = '';
  filterSettings();
  document.querySelector('main').scrollTo({ top: 0 });
  tabChanged();
}
keepsTabs('settings', () => settingsPage, (page) => { settingsPage = page; $('settingsSearch').value = ''; filterSettings(); });
// A page in a folded category has no button until its fold opens: picked
// directly, its fold opens with it.
export function showSettingsPage(name) {
  pickSettingsPage(name);
}

// The settings people change: where things are, the accounts the homelab
// uses, and how it behaves. Apps' own inputs and Setup's steps join them.
const everyday = new Set(['TZ', 'HOMELAB_DOMAIN', 'MEDIA_ROOT', 'DOWNLOADS_ROOT', 'IMMICH_UPLOAD_LOCATION', 'BACKUP_DESTINATION',
  'JELLYFIN_DATA_DIR', 'SYNC_ROOT', 'KEEP_AWAKE', 'BATTERY_SAVER', 'PHONE_COMPANION', 'AUTO_DOMAIN', 'CLOUDFLARE_API_TOKEN', 'TUNNEL_TOKEN',
  'ADGUARD_USER', 'ADGUARD_PASSWORD', 'HELPER_EMAIL', 'HEARTBEAT_URL', 'DESKTOP_ALERTS', 'QUIET_HOURS', 'UPDATES_PAUSED', 'AUTO_ROLLBACK', 'AUTO_HEAL',
  'UPDATE_CHANNEL', 'VAULTWARDEN_SIGNUPS_ALLOWED', 'DUPLICATI_SECRETS_PASSPHRASE', 'NTFY_PHONE_PASSWORD', 'TAILSCALE_AUTHKEY',
  'PROTONVPN_WIREGUARD_PRIVATE_KEY', 'PROTONVPN_SERVER_COUNTRIES', 'SEARCH_THROUGH_VPN', 'MEDIA_QUALITY', 'STALL_RESCUE_HOURS', 'QBITTORRENT_PASSWORD',
  'USENET_HOST', 'USENET_PORT', 'USENET_USER', 'USENET_PASSWORD', 'USENET_CONNECTIONS', 'TORRENT_DELAY_MINUTES', 'CROWDSEC_ENROLL_KEY',
  'ROMM_IGDB_CLIENT_ID', 'ROMM_IGDB_CLIENT_SECRET', 'ROMM_SCREENSCRAPER_USER', 'ROMM_SCREENSCRAPER_PASSWORD']);
let everydayCount = 0;
let moreCount = 0;
let settingsShowAll = false;
$('settingsAll').onclick = () => { settingsShowAll = !settingsShowAll; filterSettings(); };

// A setting's name for people; the .env key stays beside it.
const settingLabels = {
  TZ: 'Time zone', PUID: 'User ID', PGID: 'Group ID', BIND_IP: 'Apps listen on', LAN_BIND_IP: 'Proxy and DNS listen on',
  KEEP_AWAKE: 'Keep this machine awake', BATTERY_SAVER: 'Battery saver', MEDIA_ROOT: 'Media drive', DOWNLOADS_ROOT: 'Downloads folder',
  IMMICH_UPLOAD_LOCATION: 'Photos folder', BACKUP_DESTINATION: 'Backups go to', JELLYFIN_DATA_DIR: 'Jellyfin data folder', FRIGATE_RECORDINGS: 'Frigate recordings folder',
  SYNC_ROOT: 'Syncthing folder', HOMELAB_DOMAIN: 'Domain (empty: addresses on your tailnet)', HOMELAB_BASELINE: 'Apps that always start (small or full)', AUTO_DOMAIN: 'Give new apps their addresses',
  CLOUDFLARE_API_TOKEN: 'Cloudflare API token', TUNNEL_TOKEN: 'Cloudflare Tunnel token', DESKTOP_ALERTS: 'Alerts on this screen', QUIET_HOURS: 'Quiet hours (no sound at night)',
  HOME_VERDICT: 'Home opens with one headline (web page)', HELPER_EMAIL: "Your helper's email", HEARTBEAT_URL: 'Heartbeat ping URL', UPDATES_PAUSED: 'Pause nightly updates',
  VAULTWARDEN_SIGNUPS_ALLOWED: 'Vaultwarden sign-ups open', TAILSCALE_AUTHKEY: 'Tailscale auth key (optional)', TAILSCALE_HOST: 'This machine on the tailnet', TAILNET_ADMIN_APPS: 'Admin apps on the tailnet',
  PROTONVPN_WIREGUARD_PRIVATE_KEY: 'ProtonVPN WireGuard key', PROTONVPN_SERVER_COUNTRIES: 'ProtonVPN server countries', SEARCH_THROUGH_VPN: 'Search through the VPN', MEDIA_QUALITY: 'What you mostly watch on (save-space, hd or 4k)', STALL_RESCUE_HOURS: 'Try another after a stuck download (hours)',
  USENET_HOST: 'Usenet server', USENET_PORT: 'Usenet server port (SSL; empty: 563)', USENET_USER: 'Usenet user name', USENET_PASSWORD: 'Usenet password',
  USENET_CONNECTIONS: 'Usenet connections at once (empty: 8)', TORRENT_DELAY_MINUTES: 'Wait for Usenet before a torrent (minutes)',
  ADGUARD_DNS_BIND_IP: 'AdGuard Home DNS listens on', ADGUARD_DNS_RELAY: 'Answer the house’s DNS from this machine', NAMES_ON_TAILNET: 'Apps’ names lead to this machine’s Tailscale', HOST_GATEWAY: "Apps reach this machine's own apps at", SSO_HOST: 'Pocket ID address for the apps', HOMEBOX_ALLOW_REGISTRATION: 'Homebox sign-ups open',
  AUTO_ROLLBACK: 'Undo an update that breaks an app', AUTO_HEAL: 'Restart an app that stops answering', UPDATE_CHANNEL: 'Homelab update channel',
  WATCHTOWER_SCHEDULE: 'When apps update', SPEEDTEST_SCHEDULE: 'When the speed test runs', OLLAMA_MODEL: 'Model that explains logs',
  UPDATES_HELD: 'Apps with updates held',
  // Whichever Jellyfin runs, the Mac's own or the container: not named after the container's catalog entry.
  JELLYFIN_API_KEY: 'Jellyfin API key', JELLYFIN_PORT: 'Jellyfin port',
  NTFY_PUBLISH_AUTH: 'ntfy publish token, as a link', NTFY_READ_TOKEN: 'ntfy read-only token', MONEYMATTER_FRONTEND_IMAGE: 'MoneyMatter frontend image',
};
const upper = new Set(['API', 'URL', 'DNS', 'IP', 'HTTP', 'HTTPS', 'ID', 'PDF', 'AI', 'IGDB', 'SSL', 'UI', 'OCR', 'JWT', 'SSO', 'VPN']);
const wordLabels = { DB: 'database', NEXTAUTH: 'NextAuth', MEILI: 'Meilisearch', SCREENSCRAPER: 'ScreenScraper', NPM: 'Nginx Proxy Manager' };
const envPrefix = (t) => t.toUpperCase().replace(/[^A-Z0-9]+/g, '_') + '_';
function keyApp(key): [string, string] | null {
  let best: [string, string] | null = null, score = 0;
  for (const a of catalog?.apps || []) {
    const first = envPrefix(a.id.split('-')[0]);
    const prefixes = [envPrefix(a.id), envPrefix(a.name)];
    if (a.kind !== 'helper' && envPrefix(a.name).startsWith(first)) prefixes.push(first);
    for (const p of prefixes) {
      const sc = key.startsWith(p) ? p.length * 2 + (a.kind === 'helper' ? 0 : 1) : 0;
      if (sc > score) { best = [a.name, key.slice(p.length)]; score = sc; }
    }
  }
  return best;
}
export function settingLabel(key) {
  if (settingLabels[key]) return settingLabels[key];
  const app = keyApp(key);
  const words = (app ? app[1] : key).split('_').filter(Boolean).map((w) => wordLabels[w] || (upper.has(w) ? w : w.toLowerCase()));
  if (app) return [app[0], ...words].join(' ');
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// The Save button appears, with a count, once something changed.
function markChanged() {
  const n = Object.keys(changed).length;
  $('saveSettings').hidden = n === 0;
  $('saveSettings').textContent = n === 1 ? 'Save 1 change' : `Save ${n} changes`;
}

function filterSettings() {
  if (!form) return;
  form = { ...form, view: settingsView() };
  mountForm($('settingsForm'), form, formVersion);
  const searching = !!form.view.query.trim();
  const sh = shownSettings(form.pages, form.view, form.wanted, form.label, form.checks);
  for (const [id, name] of [['thisMacCard', thisMachine], ['appearanceCard', 'Appearance'], ['peopleCard', 'People'], ['phonesCard', 'Phones'], ['tailnetCard', 'Phones'], ['alertHistoryCard', 'Alerts']]) $(id).classList.toggle('offpage', searching || settingsPage !== name);
  loadAlertHistory();
  if (!onPhone() && $('settingsNav').parentElement !== $('settingsSide')) $('settingsSide').appendChild($('settingsNav'));
  const nav = { groups: navGroups, active: onSetup() ? setupPage : settingsPage, counts: searching ? sh.counts : null, pick: pickSettingsPage };
  mountNav($('settingsNav'), nav);
  if (!onPhone()) mountPagePicker($('settingsPick'), nav);
  renderGeneral();
  $('settingsForm').classList.toggle('searching', searching);
  $('settingsNone').hidden = sh.keys.size > 0 || !searching;
  $('settingsAll').hidden = searching || !sh.pageMore;
  $('settingsAll').textContent = settingsShowAll ? 'Show the everyday settings only' : `Show all settings (${sh.pageMore} more)`;
}
$('settingsSearch').oninput = filterSettings;
/** Settings' list in the sidebar again: Setup shown or left, or its steps changed. */
export function settingsNavChanged() { if (form) filterSettings(); }

// A Setup step's settings: Settings opens at the first of them, each
// marked, keeping what was typed (read first if never read).
export function showSettings(keys) {
  settingsFocus = keys;
  const kept = settingsData.at > 0;
  show('settings');
  if (kept) drawSettings(false, true);
}

$('saveSettings').onclick = async () => {
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(changed)) {
    if (isSecret(k) && v === '') continue; // keep the stored secret
    values[k] = v;
  }
  try {
    await go().SaveSettings(values);
    if (!onPhone()) stepsData.set(await go().Setup()); // check the new values (Setup is the computer's)
    await loadSettings(Object.keys(values));
  } catch (e) { showError(e); }
};
