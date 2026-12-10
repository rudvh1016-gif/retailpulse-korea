/* Keep native dialog focus, Escape, form submission and scrolling. Only the grip drags. */
(() => {
  const compact = matchMedia('(max-width: 640px)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  for (const sheet of document.querySelectorAll('dialog')) {
    const grip = document.createElement('div');
    grip.className = 'sheet-grip';
    grip.setAttribute('aria-hidden', 'true');
    sheet.prepend(grip);
    let position = 0, speed = 0, frame = 0, pointer = null;
    let origin = 0, lastY = 0, lastTime = 0;

    function paint(y) {
      position = y;
      sheet.style.transform = y ? 'translateY(' + y + 'px)' : '';
    }
    function reset() {
      cancelAnimationFrame(frame);
      pointer = null;
      speed = 0;
      paint(0);
    }
    function settle(dismiss) {
      cancelAnimationFrame(frame);
      const target = dismiss ? sheet.getBoundingClientRect().height + 8 : 0;
      let last = performance.now();
      const finish = () => {
        if (dismiss && sheet.open) sheet.close();
        reset();
      };
      if (reduced.matches || !compact.matches) return finish();
      function step(now) {
        if (!sheet.open) return reset();
        const dt = Math.min((now - last) / 1000, 0.032);
        last = now;
        // Analytical critically damped spring. Position and velocity both survive re-grabs.
        const offset = position - target;
        const impulse = speed + 23 * offset;
        const decay = Math.exp(-23 * dt);
        speed = (speed - 23 * impulse * dt) * decay;
        paint(target + (offset + impulse * dt) * decay);
        if (Math.abs(position - target) < 0.55 && Math.abs(speed) < 14) finish();
        else frame = requestAnimationFrame(step);
      }
      frame = requestAnimationFrame(step);
    }
    grip.addEventListener('pointerdown', e => {
      if (!compact.matches || !e.isPrimary || e.button !== 0 || pointer !== null) return;
      cancelAnimationFrame(frame);
      pointer = e.pointerId;
      origin = e.clientY - position;
      lastY = e.clientY;
      lastTime = e.timeStamp;
      speed = 0;
      grip.setPointerCapture(pointer);
    });
    grip.addEventListener('pointermove', e => {
      if (pointer !== e.pointerId) return;
      const delta = e.clientY - origin;
      const dt = Math.max(1, e.timeStamp - lastTime);
      speed = Math.max(-2500, Math.min(2500, 1000 * (e.clientY - lastY) / dt));
      lastY = e.clientY;
      lastTime = e.timeStamp;
      paint(delta >= 0 ? delta : delta / (4 + Math.abs(delta) / 10));
    });
    function release(e) {
      if (pointer !== e.pointerId) return;
      pointer = null;
      if (e.timeStamp - lastTime > 90) speed = 0;
      const threshold = Math.min(136, sheet.offsetHeight * 0.33);
      settle(e.type === 'pointerup' && position > 10 && position + speed * 0.16 > threshold);
    }
    grip.addEventListener('pointerup', release);
    grip.addEventListener('pointercancel', release);
    grip.addEventListener('lostpointercapture', release);
    sheet.addEventListener('close', reset);
    compact.addEventListener('change', reset);
  }
})();
