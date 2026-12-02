// Status shows every app in the previews and tests unless a shot asks
// for the folded view (statusOpen: '').
try { localStorage.setItem('homelab.statusOpen', (window.__MOCK || {}).statusOpen ?? 'all'); } catch { /* none */ }
// Tidy Up's tab kept from an earlier run, when a test gives one.
try { if ((window.__MOCK || {}).tidyTab) localStorage.setItem('homelab.tidyTab', window.__MOCK.tidyTab); } catch { /* none */ }
// A stand-in for the Go backend, so the frontend can run in a plain browser
// for screenshots and quick checks. shoot.mjs fills window.__MOCK with the
// real catalog (from `homelab apps --json`) and example state; every method
// app.go binds is answered here from that data.
(() => {
  const M = window.__MOCK;
  // The platform the page believes it runs on (os-mac and ⌘ shortcuts, or not).
  if (M.platform) Object.defineProperty(Navigator.prototype, 'platform', { get: () => M.platform });
  const listeners = {};
  const later = (v, ms = 40) => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms));
  const emit = (name, data) => (listeners[name] || []).forEach((fn) => fn(data));
  const updateState = () => ({ state: '', notes: [], files: 0, app: false, downloaded: false, installOnQuit: M.installOnQuit ?? true, canInstallOnQuit: true,
    looked: new Date(Date.now() - 3 * 60e3).toISOString(), ...(M.update || {}) });
  // Investments read again after a buy or a sale is changed or deleted: the holding's shares and paid from what is left of
  // its trades (gone with none left), its worth at the price it had; the account's balance its holdings and its cash.
  const mockTradesRead = (account, symbol) => {
    const left = (M.investTrades || []).filter((t) => t.account === account && t.symbol === symbol);
    const accounts = M.finances.plan.accounts.map((a) => {
      if (a.id !== account) return a;
      const cash = a.balance - (a.holdings || []).reduce((t, h) => t + h.value, 0);
      const holdings = (a.holdings || []).flatMap((h) => {
        if (h.symbol !== symbol) return [h];
        const shares = left.reduce((t, x) => t + (x.sold ? -x.shares : x.shares), 0);
        const paid = left.reduce((t, x) => t + (x.sold ? -x.total : x.total), 0);
        return shares > 0 ? [{ ...h, shares, paid: Math.round(paid * 100) / 100, value: Math.round((h.value / h.shares) * shares * 100) / 100 }] : [];
      });
      return { ...a, holdings, balance: Math.round((cash + holdings.reduce((t, h) => t + h.value, 0)) * 100) / 100 };
    });
    M.finances = { ...M.finances, plan: { ...M.finances.plan, accounts, holdingsRead: new Date().toISOString() } };
    const held = accounts.filter((a) => a.holdings?.length);
    return { view: M.finances, unmatched: [], accounts: held.length, holdings: held.reduce((t, a) => t + a.holdings.length, 0) };
  };
  // Lets a smoke test stand in for the Mac menu's events.
  window.__emit = emit;

  window.runtime = {
    EventsOn(name, fn) {
      (listeners[name] ??= []).push(fn);
      return () => { listeners[name] = listeners[name].filter((f) => f !== fn); };
    },
    EventsEmit: emit,
    ClipboardSetText: (v) => { M.clipboard = v; return Promise.resolve(true); },
  };

  // A stand-in for the QR code the Go side draws: a checkerboard of the same size.
  const qrStandIn = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" shape-rendering="crispEdges"><rect width="33" height="33" fill="#fff"/><path d="' +
    Array.from({ length: 25 * 25 }, (_, i) => ((i * 7919) % 3 === 0 ? `M${4 + (i % 25)} ${4 + Math.floor(i / 25)}h1v1h-1z` : '')).join('') + '"/></svg>');
  const appByID = (id) => M.catalog.apps.find((a) => a.id === id) || { id, name: id };

  window.go = { main: { App: {
    Host: () => later(M.host),
    // health: how this machine looks after the homelab (Setup's tiles, Status' line).
    // M.healthFails: Setup's facts not read (the agent not answering yet), so Home draws This machine.
    Health: () => (M.healthFails ? Promise.reject(new Error('the agent is not answering')) : later(M.health || { agent: 'running', lastCheck: new Date(Date.now() - 4 * 60000).toISOString(), power: 'plugged', keptAwake: true })),
    StartAgent: () => { M.agentStarted = true; M.health = { ...(M.health || {}), agent: 'running' }; return later(null); },
    Catalog: () => later(M.catalog),
    SavingsRows: () => later(M.savingsRows || []),
    AppGuide: (id) => later(M.guides?.[id] || {}),
    // statusDelay: a slow engine (ms); M.statusAnswered once it has answered.
    Status: () => (M.statusError ? Promise.reject(new Error(M.statusError)) : later(M.status, M.statusDelay).then((st) => { M.statusAnswered = true; return st; })),
    // lastStatus: the agent's last reading, lastStatusAge seconds old (default 20).
    LastStatus: () => later(M.lastStatus ? { status: M.lastStatus, at: new Date(Date.now() - (M.lastStatusAge ?? 20) * 1000).toISOString() } : null),
    Setup: () => later(M.setup),
    Settings: () => later(M.settings),
    Screen: () => later(M.screen || ''),
    Open: (url) => { M.opened = url; },
    SetAttention: (n) => { M.attention = n; },
    MarkSetupDone: () => later(M.setup),
    SetUpdatesPaused: (p) => { M.status.updates.paused = p; return later(M.status.updates); },
    SaveSettings: (values) => { M.saved = { ...(M.saved || {}), ...values }; return later(M.settings); },
    ChooseRoot: () => later(M.host),
    StartRuntime() { M.host = { ...M.host, runtimeOK: true, runtimeFound: 'OrbStack, engine 28.3.0' }; return later(null); },
    CreateHomelab() { M.host = { ...M.host, rootOK: true, kit: false, root: M.host.newRoot }; return later(M.host); },
    Plan(tokens, filled = {}) {
      const running = new Set(M.status.apps.filter((a) => a.state === 'running').map((a) => a.id));
      const start = [];
      const added = {};
      const waiting = [];
      for (const id of tokens) {
        const preset = M.catalog.presets.find((p) => p.id === id || p.token === id);
        for (const a of preset ? preset.apps : [id]) {
          const needs = (x) => (appByID(x).inputs || []).filter((k) => !filled[k]);
          const dep = (appByID(a).dependsOn || []).find((d) => needs(d).length);
          if (dep) { waiting.push({ app: dep, reason: `set ${needs(dep).join(', ')} in .env first` }, { app: a, reason: `needs ${appByID(dep).name}` }); continue; }
          if (needs(a).length) { waiting.push({ app: a, reason: `set ${needs(a).join(', ')} in .env first` }); continue; }
          for (const dep of appByID(a).dependsOn || []) if (!running.has(dep) && !start.includes(dep)) { start.push(dep); added[dep] = a; }
          if (!running.has(a) && !start.includes(a)) start.push(a);
        }
      }
      return later({
        ready: true, requested: tokens, added, notes: [], start,
        skips: [...tokens.filter((id) => running.has(id)).map((id) => ({ app: id, reason: 'already running' })), ...waiting],
        // Where an app fills a folder, as the computer words it (install's storesWords): Frigate's recordings.
        portChanges: [], folders: [], networks: [], problems: [],
        warnings: start.includes('frigate') ? ["Frigate's recordings go to /Volumes/Media/frigate, on a drive with 1.6 TB free; Settings › Frigate picks another folder."] : [],
        envChanges: start.flatMap((id) => (M.envFor[id] || []).map((key) => ({ key, secret: /SECRET|PASSWORD|TOKEN|KEY/.test(key), value: '' }))),
      });
    },
    // What Compose prints, as the app reads it (internal/progress): each
    // app downloads, then is set up and starts, a little apart.
    async playApps(ids) {
      const name = (id) => appByID(id).name;
      const u = (id, stage, words, percent = -1, done = false) => emit('job:app', { app: id, name: name(id), stage, words, percent, done });
      for (const p of [0, 35, 70, 100]) {
        ids.forEach((id, i) => u(id, 'downloading', `Downloading · ${Math.min(100, p + i * 10)}%`, Math.min(100, p + i * 10)));
        await later(null, 90);
      }
      for (const id of ids) { u(id, 'starting', 'Starting'); await later(null, 90); }
      for (const id of ids) { u(id, 'running', 'Running', -1, true); await later(null, 60); }
    },
    async Install(tokens) {
      const steps = [['env'], ['folders'], ['start', tokens]];
      for (const [i, [name, apps]] of steps.entries()) {
        emit('progress', { step: i + 1, steps: steps.length, name, apps, done: false });
        if (name === 'start') await this.playApps(apps.filter((id) => !(M.status.apps || []).some((a) => a.id === id && a.state === 'running')));
        await later(null, 300);
        emit('progress', { step: i + 1, steps: steps.length, name, apps, done: true });
      }
      return tokens.map((id) => ({ id, name: appByID(id).name, url: M.urls[id], next: appByID(id).next }));
    },
    // actionDelay: a slow runtime (ms); actionError: the action fails with it.
    async AppAction(id, action) {
      M.actionDone = false;
      emit('cli:log', `$ homelab ${action} ${id}`);
      for (const line of M.actionLog[action] || []) { await later(null, 120); emit('cli:log', line.replace('%s', id)); }
      if (M.actionDelay) await later(null, M.actionDelay);
      M.actionDone = true;
      if (M.actionError) throw new Error(M.actionError);
      // Which app got which action, in order (the yellow pills' tests); a restart applies new settings, as
      // homelab restart does since Dec 1.
      (M.acted ||= []).push([id, action]);
      if (action === 'restart') M.status = { ...M.status, apps: M.status.apps.map((a) => (a.id === id ? { ...a, settingsChanged: false } : a)) };
      if (action === 'start') {
        const { [id]: _, ...stopped } = M.status.stopped || {};
        M.status = { ...M.status, stopped, apps: M.status.apps.map((a) => (a.id === id ? { ...a, state: 'running', health: 'healthy' } : a)) };
      }
    },
    // Stop for a while: kept as homelab stop --until keeps it (M.stoppedUntil lists each).
    async StopUntil(id, until) {
      emit('cli:log', `$ homelab stop ${id} --until ${until}`);
      (M.stoppedUntil ||= []).push({ id, until });
      M.status = { ...M.status, stopped: { ...M.status.stopped, [id]: { since: new Date().toISOString(), until } }, apps: M.status.apps.map((a) => (a.id === id ? { ...a, state: 'stopped', health: '', since: undefined } : a)) };
    },
    Logs: (id) => later(M.logs[id] || M.logs.default),
    // What was done (internal/history): newest first, by app and search.
    History: (app, search, before) => {
      if (M.historyFails) return Promise.reject(new Error(M.historyFails));
      const q = (search || '').trim().toLowerCase();
      const all = (M.history || []).filter((e) => (!app || e.app === app) && (!q || [e.text, e.app || '', e.who].some((s) => s.toLowerCase().includes(q))) && (!before || e.id < before));
      return later(all.sort((a, b) => b.id - a.id));
    },
    AppIcon: (id) => later(M.icons?.[id] || ''),
    Explainer: () => later(M.explainer || ''),
    ExplainLogs: (id) => later(M.explained?.[id] || 'The log looks normal.', 300),
    // backupsError: Backups fails with it (a database that can't be read, a computer that can't be reached).
    Backups: () => (M.backupsError ? Promise.reject(new Error(M.backupsError)) : later(M.backups)),
    // Devices on the tailnet: none unless a case gives them (Tailscale not running).
    TailnetDevices: () => (M.tailnetDevices ? later(M.tailnetDevices) : Promise.reject(new Error('Tailscale is not running'))),
    DuplicatiJobs: () => (M.duplicatiError ? Promise.reject(new Error(M.duplicatiError)) : later(M.duplicatiJobs || [])),
    BackupGaps: () => (M.duplicatiError ? Promise.reject(new Error(M.duplicatiError)) : later(M.backupGaps || [])),
    Alerts: () => later(M.alerts || []),
    AlertLog: () => later(M.alertLog || []),
    // privacy: qBittorrent's page's Downloads are private (wiring.Privacy); none: it can't be read.
    DownloadsPrivate: () => (M.privacy ? later(M.privacy) : Promise.reject(new Error('qBittorrent is not installed'))),
    Protection: () => (M.protection ? later(M.protection) : Promise.reject(new Error('CrowdSec and the proxy are not both running'))),
    HomeDNS: () => (M.homeDNS ? later(M.homeDNS) : Promise.reject(new Error('AdGuard Home is not running'))),
    // Status's Downloads card (arr item 6): none unless a check gives one (M.downloads).
    Downloads: () => later(M.downloads || { apps: false, line: '' }),
    TrayAtLogin: () => later(!!M.trayAtLogin),
    SetTrayAtLogin: (on) => { M.trayAtLogin = on; return later(null); },
    Answers: () => later(M.answers || {}),
    Appearance: () => later({ theme: 'system', accent: '', contrast: 'system', layout: 'classic', icon: '', motion: 'system', transparency: 'system', ...M.look }),
    SetAppearance: (look) => { M.look = look; return later(look); },
    // Offered only by the Linux AppImage (mock: menuEntry set).
    MenuEntry: () => later(M.menuEntry ? { available: true, added: !!M.menuEntry.added } : { available: false, added: false }),
    SetMenuEntry: (on) => { M.menuEntry = { added: on }; return later(null); },
    // Snooze a failing check's alerts: kept on the watchdog's summary, as the app does.
    SnoozeCheck: (check, hours) => { const w = M.watchdog || {}; const z = { ...(w.snoozed || {}) }; if (hours) z[check] = new Date(Date.now() + hours * 36e5).toISOString(); else delete z[check]; M.watchdog = { ...w, snoozed: z }; return later(null); },
    // The computer's free space and power, the machine card a phone reads (core.Machine).
    Machine: () => later(M.machine || { free: 412 * 2 ** 30, total: 994 * 2 ** 30, low: false, power: 'plugged', keptAwake: true }),
    Watchdog: () => later(M.watchdog || { lastRun: '0001-01-01T00:00:00Z', checks: 0, failing: [], pending: 0 }),
    RevealReport: () => later(null),
    RecoveryKit: () => later(null),
    // homelab uninstall: its plan for the options picked, then its run.
    UninstallPlan: (o) => later(['Uninstall the homelab', '  • stop and remove every app\'s containers, and the images they use',
      ...(o.folder ? ['  ! DELETE the homelab folder /Users/anna/Homelab, with .env'] : o.data ? ['  ! DELETE the apps\' data'] : []),
      ...(o.backups ? ['  ! DELETE the backups in /Volumes/Backup/Homelab Backups', '  • keep /Users/anna/Library/CloudStorage/ProtonDrive-anna/Homelab Kopia: it is in Proton Drive'] : []),
      ...(o.everythingElse ? ['  ! DELETE EVERYTHING ELSE in OrbStack'] : []), '  • keep the media drive'].join('\n')),
    Uninstall: async (o) => {
      M.uninstalled = o;
      for (const line of ['$ homelab uninstall --apply', '  ✓ removed homelab_core', '  ✓ removed the scheduled jobs']) { await later(null, 60); emit('cli:log', line); }
      return null;
    },
    EmailReport: () => later(null),
    LastCrash: () => later(M.crashSeen ? null : M.crash || null),
    CrashSeen() { M.crashSeen = true; return later(null); },
    PendingAppUpdate: () => later(M.pendingUpdate || null),
    SetInstallOnQuit: (on) => { M.installOnQuit = on; if (M.update) M.update = { ...M.update, installOnQuit: on }; return later(null); },
    // downloadSteps: the percents its download reports (app:download) before it is in place.
    InstallAppUpdate: async () => {
      for (const p of M.downloadSteps || []) { await later(null, 200); emit('app:download', { done: p * 1000, total: 100000, percent: p }); }
      await later(null, M.downloadSteps ? 400 : 0);
      M.appInstalled = true;
      return null;
    },
    UpgradeCheck: () => (M.upgrade ? later(M.upgrade) : Promise.reject(new Error('not a git checkout'))),
    // The update (app/updates.go): M.update is what the last look found;
    // M.looks counts the looks, M.updateFails makes Update now stop.
    UpdateState: () => later(updateState()),
    LookForUpdates: (now) => { M.looks = (M.looks || 0) + 1; M.looksNow = (M.looksNow || 0) + (now ? 1 : 0); return later(updateState()); },
    ClearUpdated: () => { if (M.update) M.update = { ...M.update, updated: undefined, notInstalled: undefined }; return later(null); },
    UpdateNow: async () => {
      const u = updateState();
      if (u.state !== 'ready') throw new Error('no update is ready');
      M.updating = true;
      if (u.files) {
        emit('update:step', { step: 'files', percent: 5 });
        for (const line of ['$ homelab upgrade --apply', 'Homelab files', '  → 3 change(s) on origin/main:', '  ✓ now at origin/main']) { await later(null, 60); emit('cli:log', line); }
      }
      if (M.updateFails) {
        emit('cli:log', '  ✗ ' + M.updateFails);
        emit('update:step', { step: 'failed', percent: 0, error: M.updateFails });
        throw new Error(M.updateFails);
      }
      if (u.app) {
        emit('update:step', { step: 'app', percent: 60 });
        for (const p of M.downloadSteps || []) { await later(null, 200); emit('app:download', { done: p * 1000, total: 100000, percent: p }); }
        await later(null, 100);
        M.appInstalled = true; // the window quits here and opens on the new version
        return null;
      }
      M.update = { ...u, state: '', files: 0, notes: [], updated: { version: u.version, notes: u.notes, at: new Date().toISOString() } };
      emit('update:step', { step: 'done', percent: 100 });
      return null;
    },
    // A series (usageSeries) gives each call the next sample, for the power card's lines.
    Usage: () => later(M.usageSeries ? M.usageSeries[(M.usageAt = (M.usageAt ?? -1) + 1) % M.usageSeries.length] : M.usage || []),
    ReleaseNotes: (id) => (M.releaseNotes?.[id] ? later(M.releaseNotes[id], 300) : Promise.reject(new Error('GitHub answered 503 Service Unavailable'))),
    SavingsHistory: () => later(M.savingsHistory || []),
    UsageHistory: (days) => later((days > 1 ? M.usageWeek : M.usageDay) || { at: [], cpu: [], mem: [], apps: {}, jobs: [] }),
    // Finances: the example household read forward (finance.json, from internal/finance's TestPreview); a save keeps the plan as typed.
    // financesConflict: the first save is refused as if another device had saved first (its cushion 750).
    Finances: () => { M.financesReads = (M.financesReads || 0) + 1; return M.financesError ? Promise.reject(new Error(M.financesError)) : later(M.finances || { plan: { people: [], accounts: [], payments: [], cushion: 0 }, today: '2026-10-30', checking: '', periods: [], days: [] }); },
    SaveFinances: (plan) => {
      if (M.financesConflict) {
        M.financesConflict = false;
        M.finances = { ...M.finances, plan: { ...M.finances.plan, cushion: 750 } };
        return later(null).then(() => { throw new Error('Finances were changed on another device after this was read. The latest is shown now: check your change and save it again'); });
      }
      (M.financesSaved ??= []).push(plan); M.finances = { ...(M.finances || { today: '2026-10-30', checking: '', periods: [], days: [] }), plan }; return later(M.finances); },
    // The ledger: a week of what actually happened to the example household (ledger.json, from internal/finance's
    // TestPreview, with finance.json read forward from it); ledger: null for none yet; ledgerConflict: the first save is
    // refused as another device's would be.
    FinancesLedger: () => later(M.ledger || { rev: 'new', transactions: [] }),
    // Receipts kept (receiptsSaved, each data URL sent) and read back by name (receipts, name → data URL).
    SaveFinancesReceipt: (url) => {
      (M.receiptsSaved ??= []).push(url);
      const name = String(M.receiptsSaved.length).padStart(32, '0') + (url.startsWith('data:application/pdf') ? '.pdf' : '.jpg');
      (M.receipts ??= {})[name] = url;
      return later(name);
    },
    FinancesReceipt: (name) => (M.receipts?.[name] ? later(M.receipts[name]) : later(null).then(() => { throw new Error(`the receipt ${name} is not kept here any more`); })),
    // Firefly III's balances (firefly: [{ name, balance, currency }]); fireflyProblem: why it could not be read.
    FinancesFromFirefly: () => (M.fireflyProblem ? later(null).then(() => { throw new Error(M.fireflyProblem); }) : later(M.firefly || [])),
    FinancesFromGhostfolio: () => (M.ghostfolioProblem ? later(null).then(() => { throw new Error(M.ghostfolioProblem); }) : later(M.ghostfolio || [])),
    // Investments' Read now: the plan as it is, with investedRead's accounts' holdings (or the example's), investUnmatched said
    // back, and how many accounts and holdings Ghostfolio has; investProblem: why Ghostfolio could not be read. Each read is counted in investReads.
    FinancesReadInvestments: () => {
      M.investReads = (M.investReads || 0) + 1;
      if (M.investProblem) return later(null).then(() => { throw new Error(M.investProblem); });
      const plan = { ...M.finances.plan, holdingsRead: new Date().toISOString(), accounts: (M.finances.plan.accounts || []).map((a) => (M.investedRead?.[a.id] ? { ...a, ...M.investedRead[a.id] } : a)) };
      M.finances = { ...M.finances, plan };
      // What Ghostfolio has (investAccounts, investHoldings): by default, what the plan's accounts hold.
      const held = plan.accounts.filter((a) => a.holdings?.length);
      return later({ view: M.finances, unmatched: M.investUnmatched || [], accounts: M.investAccounts ?? held.length + (M.investUnmatched || []).length, holdings: M.investHoldings ?? held.reduce((t, a) => t + a.holdings.length, 0) });
    },
    // Get the real logo: a website's icon (here an SVG drawn from its name, kept in logosFetched); one in noLogo has none.
    FinancesFetchLogo: (site) => {
      (M.logosFetched ??= []).push(site);
      const host = String(site).replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase();
      if ((M.noLogo || []).includes(host)) return later(null).then(() => { throw new Error(`${host} has no logo it shares as a site icon: use your own image instead`); });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2a6f4f"/><text x="32" y="41" font-size="22" text-anchor="middle" fill="#fff" font-family="Arial">${host.slice(0, 3)}</text></svg>`;
      return later({ image: 'data:image/svg+xml;base64,' + btoa(svg), from: `https://${host}/apple-touch-icon.png` });
    },
    // Investments' Add a holding: a ticker or a name looked up (symbols, or a few funds and companies; findProblem: why not),
    // and a buy or sale put into Ghostfolio (each kept in investAdded; a new account added to the plan; investAddProblem: why not).
    FinancesFindSymbol: (q) => {
      if (M.findProblem) return later(null).then(() => { throw new Error(M.findProblem); });
      const all = M.symbols || [
        { symbol: 'VTI', name: 'Vanguard Total Stock Market Index Fund ETF Shares', currency: 'USD', dataSource: 'YAHOO' },
        { symbol: 'VTIAX', name: 'Vanguard Total International Stock Index Fund Admiral Shares', currency: 'USD', dataSource: 'YAHOO' },
        { symbol: 'VOO', name: 'Vanguard S&P 500 ETF', currency: 'USD', dataSource: 'YAHOO' },
        { symbol: 'AAPL', name: 'Apple Inc.', currency: 'USD', dataSource: 'YAHOO' },
        { symbol: 'BTCUSD', name: 'Bitcoin', currency: 'USD', dataSource: 'COINGECKO' },
      ];
      const t = String(q).trim().toLowerCase();
      return later(t ? all.filter((s) => s.symbol.toLowerCase().startsWith(t) || s.name.toLowerCase().includes(t)) : []);
    },
    // The Watchlist: a ticker found, followed at a made-up price (M.quotes), in the plan with today's point.
    FinancesFollow: (sym) => {
      (M.followed ??= []).push(sym.symbol);
      const price = (M.quotes || {})[sym.symbol];
      if (!price) return later(null).then(() => { throw new Error(`Ghostfolio has no price for ${sym.symbol} right now: try again later, or another ticker`); });
      const day = M.finances.today;
      const w = { symbol: sym.symbol, name: sym.name, dataSource: sym.dataSource, currency: sym.currency, since: day, from: price, price, history: [{ date: day, amount: price }] };
      M.finances = { ...M.finances, plan: { ...M.finances.plan, watch: [...(M.finances.plan.watch || []), w] } };
      return later(M.finances);
    },
    FinancesAddInvestment: (x) => {
      if (M.investAddProblem) return later(null).then(() => { throw new Error(M.investAddProblem); });
      (M.investAdded ??= []).push(x);
      if (x.newName) M.finances = { ...M.finances, plan: { ...M.finances.plan, accounts: [...M.finances.plan.accounts, { id: x.newName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: x.newName, kind: 'investment', balance: 0 }] } };
      return later({ view: M.finances, unmatched: [], accounts: 3, holdings: 9 });
    },
    // An open holding's buys and sales (investTrades, else one buy a holding from the example: its shares, at what was paid,
    // on the day it was first read); a change or a delete keeps what is left (in investChanged, investDeleted) and puts the
    // holding's shares and paid right from them, at its price; investTradeProblem: why Ghostfolio did not take it.
    FinancesInvestmentTrades: (account, symbol) => {
      M.investTrades ??= (M.finances.plan.accounts || []).flatMap((a) => (a.holdings || []).map((h) => ({ id: `${a.id}:${h.symbol}:1`, account: a.id, symbol: h.symbol, dataSource: 'YAHOO', currency: a.currency || 'USD', shares: h.shares, total: h.paid, date: h.history?.[0]?.date || '2025-01-02' })));
      return later(M.investTrades.filter((t) => t.account === account && t.symbol === symbol).sort((x, y) => (x.date < y.date ? 1 : -1)));
    },
    FinancesChangeInvestment: (t) => {
      if (M.investTradeProblem) return later(null).then(() => { throw new Error(M.investTradeProblem); });
      (M.investChanged ??= []).push(t);
      M.investTrades = M.investTrades.map((x) => (x.id === t.id ? { ...x, ...t } : x));
      return later(mockTradesRead(t.account, t.symbol));
    },
    FinancesDeleteInvestment: (account, id) => {
      if (M.investTradeProblem) return later(null).then(() => { throw new Error(M.investTradeProblem); });
      (M.investDeleted ??= []).push(id);
      const gone = M.investTrades.find((x) => x.id === id);
      M.investTrades = M.investTrades.filter((x) => x.id !== id);
      return later(mockTradesRead(account, gone?.symbol));
    },
    FinancesFromWallos: () => (M.wallosProblem ? later(null).then(() => { throw new Error(M.wallosProblem); }) : later(M.wallos || [])),
    // The calendar feed's link for the plan's key, over the tailnet; calendarProblem: no https address to give.
    FinancesCalendar: () => (M.calendarProblem ? later(null).then(() => { throw new Error(M.calendarProblem); })
      : later(M.finances?.plan?.calendarKey ? `https://homelab.tail1.ts.net:8099/finances.ics?key=${M.finances.plan.calendarKey}` : '')),
    // An export saved where the dialog said: exportPick, '' for cancelled; each kept in exported.
    ExportFinances: (name, text) => { (M.exported ??= []).push({ name, text }); return later(M.exportPick ?? `/Users/alex/Downloads/${name}`); },
    // A month to print: kept in M.printed; the app opens it in the browser.
    PrintFinances: (name, html) => { (M.printed ??= []).push({ name, html }); return later(`/Users/alex/Homelab/reports/finances/${name}`); },
    SaveFinancesLedger: (l) => {
      if (M.ledgerConflict) {
        M.ledgerConflict = false;
        return later(null).then(() => { throw new Error('Finances were changed on another device after this was read. The latest is shown now: check your change and save it again'); });
      }
      const transactions = l.transactions.map((t, i) => ({ ...t, id: t.id || `n${i + 1}` })).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      (M.ledgerSaved ??= []).push(l); M.ledger = { rev: 'r' + (M.ledgerSaved.length + 1), transactions }; return later(M.ledger); },
    Storage: () => later(M.storage || { when: new Date(Date.now() - 5 * 3600e3).toISOString(), photos: [{ name: 'Anna Smith', email: 'anna@example.com', bytes: 412e9 }, { name: 'Ben Smith', email: 'ben@example.com', bytes: 168e9 }], apps: [{ app: 'paperless', bytes: 18.4e9 }, { app: 'navidrome', bytes: 2.1e9 }, { app: 'vaultwarden', bytes: 41e6 }] }),
    SettingTests: () => later(['ADGUARD_PASSWORD', 'ADGUARD_USER', 'BACKUP_DESTINATION', 'CLOUDFLARE_API_TOKEN', 'DUPLICATI_PASSWORD', 'HEARTBEAT_URL', 'MEDIA_ROOT', 'NPM_API_EMAIL', 'NPM_API_PASSWORD', 'NTFY_PHONE_PASSWORD', 'NTFY_PUBLISH_TOKEN', 'NTFY_READ_TOKEN', 'TUNNEL_TOKEN']),
    CopySetting: (key) => { (M.copiedSettings ||= []).push(key); return later(null); },
    CopyAppKey: (id) => { (M.copiedKeys ||= []).push(id); return later(null); },
    Kept: () => later({ ...(M.kept || {}) }),
    MarkKept: (key, on) => { M.kept = { ...(M.kept || {}), [key]: on }; if (!on) delete M.kept[key]; (M.markedKept ||= []).push([key, on]); if (M.unkeptApps && key.startsWith('app:')) M.unkeptApps[key.slice(4)] = on ? 0 : 1; return later(null); },
    Unkept: () => later({ ...(M.unkeptApps || {}) }),
    ChooseFolder: () => later(''),
    TestSetting: (key) => later(M.tests?.[key] || { key, ok: true, message: 'Accepted.' }, 300),
    async Homelab(action, target, apply) {
      (M.homelabRan ||= []).push(action);
      emit('cli:log', `$ homelab ${action}`);
      const steps = apply ? M.cliSteps?.[action] || [] : [];
      for (const [i, text] of steps.entries()) { await later(null, 80); emit('cli:step', { n: i + 1, total: steps.length, text }); }
      // A preview says what the command would do (cliPreview, as the computer words it), the run what it did.
      for (const line of (!apply && M.cliPreview?.[action]) || M.cliLog[action] || ['Nothing to do.']) { await later(null, 80); emit('cli:log', line.replace('%s', target)); }
      if (apply && M.jobApps?.[action]) await this.playApps(M.jobApps[action]);
      // homelabDelay: a long command (ms more once applied), to hide it while it runs.
      if (apply && M.homelabDelay) await later(null, M.homelabDelay);
      // AdGuard Home's switch (homelab adguard relay on|off): the house answered from this computer, or, with
      // relayRefuses, the reason it couldn't take port 53.
      if (/^dns-relay-(on|off)$/.test(action) && M.homeDNS) {
        const on = action === 'dns-relay-on';
        M.homeDNS = { ...M.homeDNS, relayOn: on, engine: undefined, problem: undefined,
          lanAnswers: on && !M.relayRefuses, relayProblem: on && M.relayRefuses ? M.relayRefuses : undefined };
      }
      // Remove from an app's page: its container goes (missing on Status).
      if (apply && action === 'remove') M.status = { ...M.status, apps: M.status.apps.map((a) => (a.id === target ? { ...a, state: 'missing', health: undefined, since: undefined } : a)) };
    },
    // settingDelay: a slow change (ms); settingError: it fails with it.
    async SetAppSetting(id, setting, on) {
      (M.settingsSet ||= []).push([id, setting, on]);
      if (M.settingDelay) await later(null, M.settingDelay);
      if (M.settingError) throw new Error(M.settingError);
      if (setting === 'pinned') {
        const pinned = (M.status.pinned || []).filter((x) => x !== id).concat(on ? [id] : []);
        M.status = { ...M.status, pinned, apps: M.status.apps.map((a) => (a.id === id ? { ...a, pinned: on } : a)) };
        return;
      }
      if (setting === 'sundays') {
        M.status = { ...M.status, apps: M.status.apps.map((a) => (a.id === id ? { ...a, updateDays: on ? ['sun'] : undefined } : a)) };
        return;
      }
      if (setting === 'away') {
        M.status = { ...M.status, apps: M.status.apps.map((a) => (a.id === id ? { ...a, reach: on ? 'away' : 'home' } : a)) };
        return;
      }
      const key = setting === 'updates' ? 'held' : 'quiet';
      M.status = { ...M.status, apps: M.status.apps.map((a) => (a.id === id ? { ...a, [key]: !on } : a)) };
    },
    // runSteps: the steps a setup step's command reports (cli:step), as Docker's setup does.
    RunSetup: async (id) => {
      (M.ran ||= []).push(id);
      for (const s of M.runSteps?.[id] || []) { await later(null, 200); emit('cli:step', s); }
      // runFails: a step whose command fails, with the CLI's own last line.
      if (M.runFails?.[id]) { await later(null, 300); emit('setup:log', '✗ ' + M.runFails[id]); throw new Error(M.runFails[id]); }
      M.setup = M.setup.map((st) => (st.id === id && M.runMarksDone ? { ...st, state: 'done' } : st));
      return later(M.setup, M.runSteps?.[id] ? 800 : 600);
    },
    RunSetupChoice(id, i) { M.setup = M.setup.map((s) => (s.id === id ? { ...s, state: 'done', chosen: s.choices[i].label } : s)); return later(M.setup, 300); },
    // wireLinks: what the wiring reports, one link at a time.
    // FixQbitPassword: Connect apps' "Give qBittorrent the password in Settings"; the next Wire signs in.
    async FixQbitPassword() { M.qbitPasswordGiven = true; M.wireLinks = M.wireAfterQbitPassword || M.wireLinks; return later(null, 120); },
    async Wire() { for (const l of M.wireLinks || []) { await later(null, 80); emit('link', l); } return later(M.wireLinks || []); },
    // WireSeerr: Connect apps with Seerr's first sign-in; keeps the name only (never the password) to check.
    async WireSeerr(user, password) { M.seerrUser = user; M.seerrPasswordGiven = !!password; const links = M.wireAfterSignIn || M.wireLinks || []; for (const l of links) { await later(null, 80); emit('link', l); } return later(links); },
    Phones: () => later(M.phones || []),
    People: () => later(M.people || []),
    // Who keeps their Finances private, and when they last saved them (only that).
    PrivateFinances: () => later(M.privateFinances || {}),
    PersonAction: (action, name, email, apps) => {
      M.people ||= [];
      if (action === 'add') M.people.push({ username: name.split(' ')[0].toLowerCase(), name, email, apps, added: new Date().toISOString(), removed: '0001-01-01T00:00:00Z' });
      if (action === 'remove') M.people = M.people.filter((p) => p.username !== name);
      M.personActions = [...(M.personActions || []), [action, name, email, apps]];
      emit('cli:log', `$ homelab person ${action} ${name}`);
      return later(null, 200);
    },
    QR: () => later(qrStandIn),
    OpenNativeApp: (id) => { M.openedNative = id; return later(null); },
    Background: () => later([
      { name: 'Start the apps after a restart', what: 'Waits for the container runtime and your drives, then starts the apps.', when: 'at login', label: 'com.homelab.startup', installed: true },
      { name: 'Nightly backup', what: 'Copies the databases and settings for the encrypted off-site backup.', when: 'daily at 03:30', label: 'com.homelab.backup', installed: true },
      { name: 'Menu bar icon', what: 'Shows how the homelab is doing and opens this app.', when: 'at login', label: 'tray', installed: false }]),
    Weekly: () => later(M.weekly || { title: 'Homelab this week: 1 thing to look at', body: '\u2713 22 apps running\n\u2713 Backups: 12 copies, all fresh\n\u2022 No restore test yet (Backups \u203a Test a restore)\n\u2713 3 attacks blocked', problems: 1 }),
    Move: (direction) => { M.moved = direction; emit('cli:log', `$ homelab move ${direction}`); return later(M.moveFile ?? '/Users/you/homelab-move.tar', 200); },
    OpenWelcome: (u) => { M.opened = u; return later(null); },
    OpenSheet: (u) => { M.openedSheet = u; return later(null); },
    PairPhone: (name, canChange, finances) => { M.paired = { name, canChange, finances }; return later({ code: 'K7QX4MRA', links: M.pairLinks || ['https://homelab.example.com/#pair=K7QX4MRA', 'http://192.168.1.10:8099/#pair=K7QX4MRA'], qr: qrStandIn, wallQR: qrStandIn, off: false }); },
    // The money card a wall screen shows (M.wall), as homelab serve sends it: no amount while hidden.
    FinancesWall: () => later(M.wall || { payday: '2026-11-06', who: ['Alex'], left: 739.77, currency: 'USD', bills: [
      { name: 'Mortgage', institution: 'wellsfargo', date: '2026-11-01', amount: 1845 },
      { name: 'Netflix', institution: 'netflix', date: '2026-11-03', amount: 15.49 },
      { name: 'Internet', date: '2026-11-09', amount: 70 }] }),
    SetPhoneFinances(id, level) { M.phones = M.phones.map((p) => (p.id === id ? { ...p, finances: level || undefined } : p)); return later(M.phones); },
    SetPhoneCanChange(id, on) { M.phones = M.phones.map((p) => (p.id === id ? { ...p, canChange: on } : p)); return later(M.phones); },
    SetPhoneUntil(id, hours) { M.phones = M.phones.map((p) => (p.id === id ? { ...p, until: hours ? new Date(Date.now() + hours * 36e5).toISOString() : undefined } : p)); return later(M.phones); },
    RemovePhone(id) { M.phones = M.phones.filter((p) => p.id !== id); return later(M.phones); },
    Report: () => later({ text: 'Homelab report\n', helper: '' }, 300),
    // Tidy Up (M.tidy): what the screen reads, and its jobs: each run is kept
    // in M.tidyRuns and plays M.tidyEvents["kind action"] as media:event.
    TidyUp: () => later(M.tidy),
    TidyReview: () => later(M.tidyReview || []),
    TidyCover: () => later(''),
    TidyReveal: (path) => { M.revealed = path; return later(null); },
    // The Inbox card: what it keeps (M.tidyInbox, each call) and the folder picker's answer (M.pickFolder, '' for cancelled).
    TidySetInbox: (folders, when) => {
      (M.tidyInbox ??= []).push({ folders, when });
      M.tidy = { ...M.tidy, inbox: { ...M.tidy.inbox, folders, when } };
      return later(M.tidy);
    },
    TidyPickFolder: () => later(M.pickFolder ?? ''),
    // Where should your libraries live?: M.tidyDrives, M.tidyPlaces[root] (else each library new there), what was kept
    // (M.mediaRoots, each call), and the folder picker's answer (M.pickMediaFolder).
    // Name these songs' Look it up: M.tidyAlbums (what MusicBrainz found), or M.tidyAlbumsFail (why it couldn't ask).
    TidyFindAlbums: (artist, album) => (M.tidyAlbumsFail ? Promise.reject(new Error(M.tidyAlbumsFail)) : later(M.tidyAlbums || [], 80)),
    // It's a film…'s and It's an episode…'s Look it up: M.tidyTitles.movie or .show, or M.tidyTitlesFail (why it couldn't ask).
    TidyFindTitles: (kind, name) => (M.tidyTitlesFail ? Promise.reject(new Error(M.tidyTitlesFail)) : later(M.tidyTitles?.[kind] || [], 80)),
    TidyDrives: () => later(M.tidyDrives || []),
    TidyPlace: (root) => later(M.tidyPlaces?.[root] || { root, libraries: ['music', 'books', 'movies', 'tv', 'audiobooks'].map((kind) => ({ kind, folder: root + '/' + (kind === 'books' ? 'Books' : kind), found: false, items: 0 })) }),
    TidySetMediaRoot: (root) => {
      (M.mediaRoots ??= []).push(root);
      M.tidy = { ...M.tidy, mediaRoot: root };
      return later(M.tidy);
    },
    TidyPickMediaFolder: () => later(M.pickMediaFolder ?? ''),
    // The groups folded on Status, kept by the computer for every device: M.statusFolds, and what was saved.
    StatusFolds: () => later(M.statusFolds || {}),
    // Send to my phone: the paired phones a page can go to (no wall screen), and each send kept to look at.
    SendTargets: () => later(M.sendTargets ?? [{ id: 'p1', name: "Sam's iPhone", finances: true }, { id: 'p2', name: 'The iPad' }, { id: 'p3', name: "Anna's iPhone", member: true, apps: ['immich-server'] }]),
    // The Collection's pictures: a card's own photo kept by its name (as the computer names it), and read back.
    SaveFinancesCardPicture: (dataURL) => { const name = 'ab'.repeat(16) + '.jpg'; (M.cardPictures ??= {})[name] = dataURL; return later(name); },
    FinancesCardPicture: (name) => later(M.cardPictures?.[name] || ''),
    // Update prices: what a read from TCGdex did (made up), and each card's prices over time.
    FinancesUpdatePrices: () => later(M.pricesRead ?? { updated: 3, kept: 1, notFound: ['Leaf Lizard'], unclear: ['Volt Mouse'] }),
    FinancesCardPrices: () => later(M.cardPrices ?? { 'ember-fox': [{ date: '2026-09-01', amount: 120 }, { date: '2026-10-01', amount: 150 }, { date: '2026-10-29', amount: 182.4 }] }),
    SendToPhone: (device, link, title) => { (M.sent ??= []).push({ device, link, title }); return later(null); },
    SetStatusFolds: (open) => { M.statusFolds = open; (M.statusFoldsSaved ??= []).push(open); return later(null); },
    TidyStop: () => { M.tidyStopped = true; return later(null); },
    // What waits to be organized (app/tidydrop.go): M.staged; Choose files… adds M.chosen; × takes one off.
    TidyStaged: () => later(M.staged || []),
    TidyChooseFiles: () => { M.staged = [...(M.staged || []), ...(M.chosen || [])]; return later(M.staged); },
    TidyUnstage: (id) => { M.staged = (M.staged || []).filter((f) => id && f.id !== id); return later(M.staged); },
    // A job this window didn't start: M.tidyLocks plays what each ask finds (its step and bar); one with no lock ends it.
    TidyLock: () => {
      // M.tidyLockFails: how many asks fail first (a busy disk, say), then they answer.
      if (M.tidyLockFails > 0) { M.tidyLockFails--; return Promise.reject(new Error('open data/homelab.media.lock: resource busy')); }
      const r = M.tidyLocks?.length ? M.tidyLocks.shift() : (M.tidy?.lock ? { lock: M.tidy.lock, now: {} } : { now: {} });
      if (!r.lock && M.tidy) M.tidy = { ...M.tidy, lock: undefined };
      return later(r);
    },
    // Stop on a job this window didn't start: kept in M.tidyStoppedElsewhere; it ends after M.tidyStopSlow ms.
    TidyStopElsewhere: (pid, start) => {
      M.tidyStoppedElsewhere = [pid, start];
      setTimeout(() => { if (M.tidy) M.tidy = { ...M.tidy, lock: undefined }; }, M.tidyStopSlow || 0);
      return later(null);
    },
    // M.tidyStopSlow: the engine takes that many ms to reach a safe point after Stop.
    ...(M.tidyStopSlow ? { TidyStop: () => { setTimeout(() => { M.tidyStopped = true; }, M.tidyStopSlow); return later(null); } } : {}),
    // M.tidyUpFails, M.tidyReviewFails: how many reads fail first (then they answer), and M.tidyFailWhy what they say.
    ...(M.tidyUpFails ? { TidyUp: () => (M.tidyUpFails-- > 0 ? Promise.reject(new Error(M.tidyFailWhy || 'open data/media.json: permission denied')) : later(M.tidy)) } : {}),
    ...(M.tidyReviewFails ? { TidyReview: () => (M.tidyReviewFails-- > 0 ? Promise.reject(new Error(M.tidyFailWhy || "Calibre's database is locked")) : later(M.tidyReview || [])) } : {}),
    async TidyRun(kind, action, args, yes) {
      (M.tidyRuns ??= []).push([kind, action, args, yes]);
      for (const ev of M.tidyEvents?.[`${kind} ${action}`] || [{ type: 'ok', text: 'Done' }, { type: 'result', action, ok: true }]) { await later(null, 60); emit('media:event', ev); }
      if (M.tidyFails?.[`${kind} ${action}`]) throw new Error(M.tidyFails[`${kind} ${action}`]);
      // M.tidyAfter: what a job changes once it's done (Install: ffmpeg found, the scan that wanted it no longer fails).
      if (M.tidyAfter?.[`${kind} ${action}`]) Object.assign(M, M.tidyAfter[`${kind} ${action}`]);
      // M.tidyHold: a job still running (until TidyStop).
      if (M.tidyHold) await new Promise((r) => { const t = setInterval(() => { if (M.tidyStopped) { clearInterval(t); r(); } }, 50); });
      // M.tidyStopThrows: a stopped job ends as the computer's does, with its error (app/tidy.go).
      if (M.tidyStopThrows && M.tidyStopped) throw new Error('stopped: it picks up where it left off next time');
      // Organize: what it filed no longer waits (app/tidy.go tells the window).
      if (kind === 'inbox' && action === 'organize') { M.staged = (M.staged || []).filter((f) => !args.includes(f.id)); emit('tidy:staged', M.staged); }
      return later(null);
    },
    AddCustom: () => later(M.catalog),
  } } };
  // Every call the page makes, by method (M.calls), for the checks that
  // count what a click asks the backend.
  const app = window.go.main.App;
  // StatusBoard as the app answers it: Status, with each card asked for
  // as a status:card event once its read is in (the cards' own mocks,
  // not counted as calls); the ones from files alongside Status, the rest
  // once it is read, and the pages' answers while it still checks them.
  // M.cardDelay holds a card back so many milliseconds more.
  const own = { ...app };
  const cardOf = { machine: 'Machine', watchdog: 'Watchdog', crash: 'LastCrash', savings: 'SavingsHistory', storage: 'Storage', alerts: 'Alerts', usage: 'Usage', week: 'Weekly', protection: 'Protection', downloads: 'Downloads', answers: 'Answers' };
  const files = ['watchdog', 'crash', 'savings', 'storage'];
  app.StatusBoard = (n, want) => {
    const card = (name) => later(null, M.cardDelay?.[name] || 0).then(() => own[cardOf[name]]()).then(
      (data) => emit('status:card', { board: n, name, data }),
      (e) => emit('status:card', { board: n, name, data: null, error: String((e && e.message) || e) }));
    want.filter((w) => files.includes(w)).forEach(card);
    return own.Status().then((st) => {
      want.filter((w) => !files.includes(w)).forEach(card);
      if (st.checking) card('answers');
      return st;
    });
  };
  // A paired phone (shoot.mjs's phone shots): the page is marked before any
  // script runs, as homelab serve marks it (companion.Page), and a method
  // the companion does not serve (serve.go's phoneMethods, or M.phoneMethods
  // for an older one) is refused as it refuses it (M.refused lists them).
  // Open stays the phone's own: companion.js opens the link itself.
  if (M.phoneMethods) {
    // The form as a phone gets it (serve.go's listPhoneSettings): every setting, and the ones it may not change.
    const desk = app.Settings, deskSave = app.SaveSettings;
    const phoneForm = (list) => ({ settings: list, computerOnly: (list || []).filter((x) => x.secret || ['PHONE_COMPANION', 'BIND_IP'].includes(x.key) || x.key.startsWith('TAILSCALE_')).map((x) => x.key) });
    app.Settings = () => desk().then(phoneForm);
    app.SaveSettings = (values) => deskSave(values).then(phoneForm);
    const mark = () => document.documentElement.classList.add(...M.phone);
    if (document.documentElement) mark();
    else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); mark(); } }).observe(document, { childList: true });
    M.refused = [];
    // Only the companion has Verdict (internal/verdict).
    app.Verdict = () => { M.verdictReads = (M.verdictReads || 0) + 1; return M.verdictFails ? later(null).then(() => { throw new Error(M.verdictFails); }) : later(M.verdict || null); };
    for (const name of Object.keys(app)) {
      // The stand-in's own helpers (lower case, as playApps) are no method of the computer's: never refused.
      if (name === 'Open' || M.phoneMethods.includes(name) || /^[a-z]/.test(name)) continue;
      app[name] = () => { M.refused.push(name); return Promise.reject(Object.assign(new Error('not on the phone: use Homelab Wizard on the computer'), { name: 'NotOnPhone' })); };
    }
  }
  // A household member's phone (M.person, her username): whose phone it is,
  // as companion.js reads it, and her private Finances as the computer keeps
  // them (serve.go's sealed methods): M.sealed is the envelope it can't open,
  // M.sealedRev its rev; once sealed, the plain Finances calls are refused.
  // M.sealedConflict: the next sealed save is refused as if another of her
  // devices had saved first. The projection stands in for finance.wasm (the
  // example household's view, with her plan in it). M.passkey: Face ID's
  // passkey stands in, giving the same secret each time ('noprf': a passkey
  // that gives none, so a passphrase instead).
  if (M.person) {
    window.phoneMe = Promise.resolve({ person: M.person, personName: 'Anna', finances: M.phoneFinances || 'edit' });
    // M.away: the computer doesn't answer (as companion.js says it: an Away error); M.meAway, nor does /api/me.
    // sessionStorage's mock.next is what a case sets for the page opened again (its reload), as the phone would be.
    try { const next = sessionStorage.getItem('mock.next'); if (next) { Object.assign(M, JSON.parse(next)); sessionStorage.removeItem('mock.next'); } } catch { /* none */ }
    if (M.meAway) window.phoneMe = Promise.resolve({});
    const away = () => later(null).then(() => { throw Object.assign(new Error("The homelab can't be reached from here: at home, or with Tailscale on, it can."), { name: 'Away' }); });
    window.homelabFinance = { project: (plan) => ({ view: JSON.stringify({ ...(M.finances || {}), plan: JSON.parse(plan) }) }) };
    const sealedRev = () => (M.sealedRev ??= 'sealed-1');
    app.FinancesSealed = () => later(M.sealed ? { ...M.sealed, rev: sealedRev() } : null);
    app.SaveFinancesSealed = (rev, e) => {
      if (M.sealedConflict) { M.sealedConflict = false; M.sealedRev = 'sealed-elsewhere'; }
      if (M.sealed ? rev !== sealedRev() : rev !== 'new') return later(null).then(() => { throw new Error('Finances were changed on another device after this was read. The latest is shown now: check your change and save it again'); });
      if (rev === 'new') M.plainRemoved = true;
      M.sealed = e;
      M.sealedRev = 'sealed-' + ((M.sealedSaves = (M.sealedSaves || 0) + 1) + 1);
      return later({ rev: M.sealedRev });
    };
    app.FinancesSealedReceipt = (name) => (M.sealedReceipts?.[name] ? later(M.sealedReceipts[name]) : later(null).then(() => { throw new Error('no such receipt'); }));
    app.SaveFinancesSealedReceipt = (sealed) => { const name = `${String(Object.keys(M.sealedReceipts ??= {}).length).padStart(32, '0')}.sealed`; M.sealedReceipts[name] = sealed; return later(name); };
    for (const name of ['Finances', 'SaveFinances', 'FinancesLedger', 'SaveFinancesLedger', 'FinancesReceipt', 'SaveFinancesReceipt', 'FinancesWall']) {
      const plain = app[name];
      app[name] = (...args) => (M.sealed ? later(null).then(() => { throw new Error('your Finances are private: they open on your own phone, with Face ID or your recovery code, not from the computer'); }) : plain(...args));
    }
    // What the household shares with her (M.shared, as memberShared), and privacy turned off: refused for a stale
    // rev, or a ledger naming a sealed receipt (as the computer's SaveLedger refuses one); M.unsealed is what came.
    app.FinancesShared = () => later(M.shared || { currency: 'USD', shares: [] });
    app.UnsealFinances = (rev, plan, ledger) => {
      if (!M.sealed || rev !== sealedRev()) return later(null).then(() => { throw new Error('Finances were changed on another device after this was read. The latest is shown now: check your change and save it again'); });
      const bad = (ledger.transactions || []).find((t) => t.receipt && !/^[0-9a-f]{32}\.(jpg|png|webp|pdf)$/.test(t.receipt));
      if (bad) return later(null).then(() => { throw new Error(`${bad.date}: no receipt "${bad.receipt}"`); });
      M.unsealed = { plan, ledger };
      M.sealed = null;
      M.sealedReceipts = {};
      M.finances = { ...M.finances, plan };
      M.ledger = { rev: 'l-plain', transactions: ledger.transactions || [] };
      return later(true);
    };
    for (const name of ['FinancesSealed', 'SaveFinancesSealed', 'FinancesSealedReceipt', 'SaveFinancesSealedReceipt', 'UnsealFinances', 'FinancesShared', 'Finances', 'FinancesLedger']) {
      const there = app[name];
      app[name] = (...args) => (M.away ? away() : there(...args));
    }
    if (M.passkey) {
      const secret = new Uint8Array(32).fill(7);
      const answer = () => ({ rawId: new Uint8Array([1, 2, 3, 4]).buffer, getClientExtensionResults: () => ({ prf: M.passkey === 'noprf' ? { enabled: false } : { enabled: true, results: { first: secret.slice().buffer } } }) });
      Object.defineProperty(navigator, 'credentials', { value: { create: async () => { M.passkeyMade = (M.passkeyMade || 0) + 1; return answer(); }, get: async () => { M.passkeyAsked = (M.passkeyAsked || 0) + 1; return answer(); } } });
    }
  }
  M.calls = {};
  for (const [name, fn] of Object.entries(app)) {
    if (typeof fn === 'function' && /^[A-Z]/.test(name)) app[name] = function (...args) { M.calls[name] = (M.calls[name] || 0) + 1; return fn.apply(this, args); };
  }
})();
