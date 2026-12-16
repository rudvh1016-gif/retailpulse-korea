// Each visible row gets its own sequence, including cards stacked on narrow screens.
export function revealComparison(container, selector, seen = new Set()) {
  if (!window.IntersectionObserver || !Element.prototype.animate) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;
  const cards = [...container.querySelectorAll(selector)];
  const running = new Set();
  const observer = new IntersectionObserver(entries => {
    const visible = cards.filter((card, i) => !seen.has(i) && entries.some(entry =>
      entry.target === card && entry.isIntersecting && entry.intersectionRatio >= 0.12));
    visible.forEach((target, i) => {
      observer.unobserve(target);
      seen.add(cards.indexOf(target));
      const animation = target.animate([
        { opacity: 0, transform: 'translate(-10px, 24px)' },
        { opacity: 1, transform: 'translate(0, 0)' }
      ], { duration: 760, delay: i * 180, easing: 'cubic-bezier(.22,.68,.28,1)', fill: 'backwards' });
      running.add(animation);
      animation.onfinish = () => running.delete(animation);
    });
  }, { threshold: 0.12 });
  cards.forEach((card, i) => { if (!seen.has(i)) observer.observe(card); });
  function stop() {
    observer.disconnect();
    running.forEach(animation => animation.cancel());
    motion.removeEventListener('change', stop);
  }
  motion.addEventListener('change', stop);
  return stop;
}
