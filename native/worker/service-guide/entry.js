// This file runs before the live reader boots. Fragment shortcuts always win.
(() => {
  if (location.hash || location.search) return;
  try {
    const key = 'koretail:service-guide:seen';
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
    if (localStorage.getItem(key) === '1') location.replace('./service-guide.html');
  } catch {
    // A device with storage disabled must still open its work screen.
  }
})();
