// IntersectionObserver alone also sees numbers behind a modal.
export function shiftCover() {
  return document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]:not([hidden])');
}
export function shiftUncovered() {
  // The arrival guide is in a shadow root. Its host page exposes both
  // the loading cover and the actual dialog via this attribute.
  const intro = document.documentElement?.dataset?.koretailIntro;
  return intro !== 'pending' && intro !== 'open' && document.visibilityState === 'visible' && !shiftCover();
}
export function onShiftVisibility(check: () => void) {
  const toggle = (event:Event) => {
    if ((event.target as Element | null)?.tagName === 'DIALOG') check();
  };
  document.addEventListener('visibilitychange',check);
  document.addEventListener('toggle',toggle,true);
  // Older engines do not fire toggle on a native dialog. Watch just these nodes.
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check);
  if (observer) {
    if (document.documentElement) observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-koretail-intro']});
    document.querySelectorAll('dialog').forEach(dialog=>observer.observe(dialog,{attributes:true,attributeFilter:['open']}));
  }
  return ()=>{
    document.removeEventListener('visibilitychange',check);
    document.removeEventListener('toggle',toggle,true);
    observer?.disconnect();
  };
}

/** A proxy for exposure, never a claim that someone read or understood a result. */
export function watchShiftNumber(node: Element, report: () => void): () => void {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observer: IntersectionObserver | undefined;
  let stopped = false;
  function cancel() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function belowThreshold(entry: IntersectionObserverEntry) {
    return !entry.isIntersecting || entry.intersectionRatio < 0.5;
  }
  function observe() {
    cancel();
    observer?.disconnect();
    observer = undefined;
    if (stopped || !shiftUncovered()) return;
    const active = new IntersectionObserver(entries => {
      if (observer !== active || stopped) return;
      for (const e of entries) {
        if (belowThreshold(e) || !shiftUncovered()) {
          cancel();
        } else if (timer === undefined) {
          const handle = setTimeout(() => {
            if (stopped || timer !== handle || observer !== active || !shiftUncovered() || !node.isConnected) return;
            // A scroll exit may already be queued before the timeout runs.
            if (active.takeRecords?.().some(belowThreshold)) {
              observe();
              return;
            }
            stop();
            report();
          }, 3000);
          timer = handle;
        }
      }
    }, {threshold: [0, 0.5]});
    observer = active;
    active.observe(node);
  }
  function stop() {
    stopped = true;
    observer?.disconnect();
    cancel();
    unsubscribe();
  }
  const unsubscribe = onShiftVisibility(observe);
  observe();
  return stop;
}
