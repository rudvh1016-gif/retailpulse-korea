export type AirportSection = 'now' | 'arrivals' | 'flights' | 'stores' | 'history';

export function airportSectionRoute(query: URLSearchParams, hash: string, scope: string) {
  const requested = query.get('section');
  const storeLink = requested === 'mystore' || hash === '#mystore';
  const detailLink = requested === 'arrivals' || requested === 'flights' || requested === 'history';
  const section: AirportSection = storeLink ? 'stores' : detailLink ? requested : 'now';
  // Explicit building links keep the dedicated concourse screen. A saved concourse
  // preference alone must not hide a linked terminal-level arrivals or history view.
  const concourse = scope === 'CONCOURSE' &&
    (storeLink || !detailLink || query.has('building') || query.has('terminal'));
  return { section, concourse };
}

export function setAirportSectionQuery(query: URLSearchParams, section: AirportSection) {
  if (section === 'now') query.delete('section');
  else query.set('section', section === 'stores' ? 'mystore' : section);
}
