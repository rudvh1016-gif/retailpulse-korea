'use client';
import { useSyncExternalStore } from 'react';

// One presentation clock for the mounted panels. The next wall-clock minute
// includes KST midnight. No provider timestamps or network reads live here.
const listeners = new Set<() => void>();
let time: number | null = null;
let timer: number | undefined;
function tick() {
  window.clearTimeout(timer);
  if (!listeners.size || document.visibilityState === 'hidden') return;
  const now = Date.now();
  time = now;
  timer = window.setTimeout(tick, 60_000 - now % 60_000);
  for (const listener of listeners) listener();
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    window.addEventListener('pageshow', tick);
    tick();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('focus', tick);
    window.removeEventListener('pageshow', tick);
    window.clearTimeout(timer);
    time = null;
  };
}
const snapshot = () => time;
const initial = () => null;
export function usePresentationClock(reference: string): number {
  return useSyncExternalStore(subscribe, snapshot, initial) ?? Date.parse(reference);
}
