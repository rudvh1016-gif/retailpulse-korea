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
  function observe() {
    cancel();
    observer?.disconnect();
    observer = undefined;
    if (stopped || document.visibilityState !== 'visible') return;
    const active = new IntersectionObserver(entries => {
      if (observer !== active || stopped) return;
      for (const e of entries) {
        if (!e.isIntersecting || e.intersectionRatio < 0.5 || document.visibilityState !== 'visible') {
          cancel();
        } else if (timer === undefined) {
          timer = setTimeout(() => {
            if (stopped || observer !== active || document.visibilityState !== 'visible' || !node.isConnected) return;
            stop();
            report();
          }, 3000);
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
    document.removeEventListener('visibilitychange', observe);
  }
  document.addEventListener('visibilitychange', observe);
  observe();
  return stop;
}
