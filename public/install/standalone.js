// If an OS starts the saved URL rather than the manifest start_url, recover to the app.
if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) {
  window.location.replace(document.querySelector("main").dataset.home);
}
