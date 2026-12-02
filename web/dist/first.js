// Run before the page is first painted: a device whose web page was one page
// the last time (screens/status.ts, drawTop, keeps that) opens as one, rather
// than with the side menu until the computer has answered. Home's old app list
// waits for the first answer too, 8 seconds at most. The desktop app's window
// never keeps it, and a wall screen has no top row.
(function () {
  'use strict';
  try {
    if (localStorage.getItem('homelab.onepage') !== '1') return;
    if (localStorage.getItem('homelab.companion.kiosk') === '1' || /(?:^|[#&])kiosk(?:&|$)/.test(location.hash)) return;
  } catch (e) { return; }
  const root = document.documentElement;
  root.classList.add('onepage', 'homewait');
  setTimeout(() => root.classList.remove('homewait'), 8000);
})();
