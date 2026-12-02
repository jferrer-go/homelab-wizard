
export interface HealthTrouble {
  id: string;
  name: string;
  words: string; // as its row on Status says it: "Unhealthy", "Not answering: …"
}

let apps: HealthTrouble[] | null = null; // null until Status has been read
let checks: string[] = [];
let open: (() => void) | null = null;
let verdict: { text: string; tone: 'ok' | 'warn' | 'bad' } | null = null;

/** The apps in trouble, from each Status drawn. */
export function setHealthApps(list: HealthTrouble[], toStatus: () => void) { apps = list; open = toStatus; drawHealth(); }
/** The watchdog's failing checks that are no app's (an app's is in its row). */
export function setHealthChecks(list: string[]) { checks = list; drawHealth(); }

const listed = (names: string[]) => (names.length <= 3 ? names.slice(0, -1).join(', ') + (names.length > 1 ? ' and ' : '') + names[names.length - 1] : `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`);

/** The verdict Home opens with, where it is on: the line says the same, never a second opinion. Null: as before. */
export function setHealthVerdict(v: typeof verdict) { verdict = v; drawHealth(); }

/** What the line says: empty when all is well. */
function trouble(): string {
  if (!apps) return '';
  if (apps.length === 1) return `${apps[0].name}: ${apps[0].words}`;
  if (apps.length) return `${apps.length} apps need a look: ${listed(apps.map((a) => a.name))}`;
  if (checks.length === 1) return `The watchdog's check of ${checks[0]} is failing`;
  if (checks.length) return `${checks.length} of the watchdog's checks are failing: ${listed(checks)}`;
  return '';
}

/** Draws the line for the screen showing: none on Home, an app's page, or Backups, a page of Home (the owner, Nov 28:
 * it said All well above Backups' breadcrumbs, where no other page of Home has it). */
export function drawHealth() {
  const el = document.getElementById('oneLine');
  const text = document.getElementById('oneText');
  const btn = document.getElementById('oneOpen') as HTMLButtonElement | null;
  if (!el || !text || !btn) return;
  const on = document.querySelector('.screen.active')?.id;
  const said = verdict ? (verdict.tone === 'ok' ? '' : verdict.text) : trouble();
  el.hidden = !apps || on === 'status' || on === 'app' || on === 'backups';
  // Stopped apps alone are amber, as their dots are; an app down, unwell or not answering, or a failing check, red.
  const mild = verdict ? verdict.tone === 'warn' : !!said && !!apps?.length && apps.every((a) => /^Stopped/.test(a.words));
  el.classList.toggle('trouble', !!said);
  el.classList.toggle('mild', mild);
  text.className = said ? (mild ? 'warn' : 'bad') : 'ok';
  text.textContent = said || (verdict ? `✓ ${verdict.text}` : '✓ All well');
  btn.hidden = !said;
  btn.onclick = () => open?.();
}
