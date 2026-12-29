import {readStoredJson} from './read-stored-json';

/** One-use, short-lived read-ahead. The JSON body is covered by the original
 * deadline; an unused or evicted read cannot keep a connection alive forever. */
export function createPrimedMonthReads(now = () => Date.now(), freshnessMs = 10_000, capacity = 8) {
  if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError('Invalid primed read capacity');
  const entries = new Map<string, {at: number; controller: AbortController; value: Promise<unknown>}>();
  const discard = (url: string) => {
    const entry = entries.get(url);
    entries.delete(url);
    entry?.controller.abort();
  };
  return {
    prime(url: string) {
      const saved = entries.get(url);
      const at = now();
      if (saved && at >= saved.at && at - saved.at < freshnessMs) return;
      if (saved) discard(url);
      while (entries.size >= capacity) discard(entries.keys().next().value!);
      const controller = new AbortController();
      const value = readStoredJson<unknown>(url, {cache: 'no-store', signal: controller.signal});
      entries.set(url, {at, controller, value});
      // A failed prefetch is a miss. A late rejection of an evicted request
      // must not remove a newer read for the same URL.
      void value.catch(() => {
        if (entries.get(url)?.value === value) entries.delete(url);
      });
    },
    take(url: string, signal: AbortSignal): Promise<unknown> | null {
      const entry = entries.get(url);
      if (!entry) return null;
      entries.delete(url);
      const age = now() - entry.at;
      if (age < 0 || age >= freshnessMs) { entry.controller.abort(); return null; }
      const cancel = () => entry.controller.abort(signal.reason);
      if (signal.aborted) { cancel(); return Promise.reject(signal.reason); }
      else signal.addEventListener('abort', cancel, {once: true});
      return entry.value.finally(() => signal.removeEventListener('abort', cancel));
    },
    size: () => entries.size,
  };
}
