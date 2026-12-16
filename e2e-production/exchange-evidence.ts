type Quote = {day: string; amount: string; verifiedAt: string};
type ServerQuote = {day: string | null; amount: string | null; verifiedAt: string | null; headerTime: string | null};

// Run against the original navigation response, before the app reconciles it
// with the independently cached public API. A template keeps scripts inert.
export function initialExchangeQuote(html: string): ServerQuote | null {
  const template = document.createElement('template');
  template.innerHTML = html;
  const panel = template.content.querySelector('[data-testid="airport-duty-free-exchange"]');
  const today = panel?.querySelector('[data-rate-day="today"][data-state="VERIFIED"]');
  if (!panel || !today) return null;
  return {
    day: today.getAttribute('data-rate-date'),
    amount: today.querySelector('.duty-free-today-value strong')?.textContent ?? null,
    verifiedAt: today.querySelector('.duty-free-day-basis time')?.getAttribute('datetime') ?? null,
    headerTime: panel.querySelector('summary .k-rate-time time')?.getAttribute('datetime') ?? null,
  };
}

export function expectedExchangeTime(api: Quote, initial: ServerQuote | null,
  cache: {age: string | null; date: string | null}): string {
  // Keep the API's exact timestamp unless both server-rendered times prove
  // a newer verification of the same quote during this cache entry's lifetime.
  if (!initial?.verifiedAt || initial.verifiedAt !== initial.headerTime ||
      initial.day !== api.day || initial.amount !== api.amount ||
      !cache.date || !cache.age || !/^[1-9]\d*$/.test(cache.age)) return api.verifiedAt;
  const age = Number(cache.age);
  const served = Date.parse(cache.date);
  const checked = Date.parse(initial.verifiedAt);
  return Number.isSafeInteger(age) && checked > Date.parse(api.verifiedAt) &&
    checked >= served - age * 1000 && checked < served + 1000
    ? initial.verifiedAt : api.verifiedAt;
}
