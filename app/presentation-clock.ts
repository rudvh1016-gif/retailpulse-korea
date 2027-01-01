'use client';
import { useEffect, useState } from 'react';

/** A presentation clock only. It never triggers a fetch or changes source times.
 * Originally moved from ./area-demand-card, which re-exports it, so the airport
 * glance can use it without downloading that card and its charts. */
export function usePresentationClock(reference: string): number {
  const [time, setTime] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setTime(Date.now());
    const start = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 60_000);
    const resume = () => { if (document.visibilityState === 'visible') update(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      window.clearTimeout(start); window.clearInterval(interval);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
    };
  }, []);
  return time ?? Date.parse(reference);
}
