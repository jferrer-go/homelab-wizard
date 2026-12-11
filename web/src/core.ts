// What every part of the frontend uses: the Go methods, finding elements,
// saying an error, and which system this is.

export const go = () => window.go.main.App;
/** The settings, as Settings answers: the list itself on the computer, {settings, computerOnly} on a phone. */
export const settingList = (r: unknown): settings.Setting[] =>
  Array.isArray(r) ? r : ((r as { settings?: settings.Setting[] } | null)?.settings || []);
/** Whether this page is the phone companion (homelab serve marks it). */
export const onPhone = () => document.documentElement.classList.contains('companion');
/** A method the phone's computer does not serve (companion.js names its 404 so): an older computer's, or one of the desktop app's own. */
export const notOnPhone = (e: unknown) => (e as Error | null)?.name === 'NotOnPhone';
/** An element by ID, loosely typed: it may be an input, a button, a details. */
export const $ = (id: string): any => document.getElementById(id);
/** The elements a selector finds, loosely typed like $. */
export const $$ = (sel: string, root: ParentNode = document): any[] => [...root.querySelectorAll(sel)];
/** The first element a selector finds, or null; loosely typed like $. */
export const $1 = (sel: string, root: ParentNode = document): any => root.querySelector(sel);

let errorTimer = 0;
export function showError(e) {
  // The phone away from the homelab (companion.js): the line at the top already says so.
  if (e?.name === 'Away' && document.documentElement.classList.contains('away')) return;
  const el = $('error');
  el.textContent = String((e && e.message) || e);
  el.hidden = false;
  clearTimeout(errorTimer);
  errorTimer = setTimeout(() => (el.hidden = true), 6000);
}

// Each platform's conventions (style.css): html.os-mac, os-windows, or os-linux.
const platform = navigator.platform || navigator.userAgent;
export const osName = /Mac/.test(platform) ? 'mac' : /Win/.test(platform) ? 'windows' : 'linux';
document.documentElement.classList.add('os-' + osName);
export const isMac = osName === 'mac';
// This computer, as each system calls it (.env.example's "This Mac" section).
export const thisMachine = isMac ? 'This Mac' : osName === 'windows' ? 'This PC' : 'This machine';
export const mod = isMac ? '⌘' : 'Ctrl+';

/** How old a screen's data may be when it is picked before it is read again (app.ts). */
export const minute = 60000;

/** What an error says, in plain text. */
export const errorText = (e) => String((e && e.message) || e);
