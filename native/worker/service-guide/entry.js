// This file runs before the live reader boots. Fragment shortcuts always win.
(() => {
  if (location.hash || location.search) return;
  try {
    if (localStorage.getItem('koretail:service-guide:entered') === '1') return;
    location.replace('./service-guide.html');
  } catch {
    // A device with storage disabled must still open its work screen.
  }
})();
