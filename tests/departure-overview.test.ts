import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DepartureOverview } from '../app/departure-overview';
import { GlanceSearch } from '../app/glance-search';
import { destinationOf } from '../lib/airport-destinations';
import type { MapFlight } from '../lib/airport-departure-map';

const day = '2026-12-12';
const midnight = Date.parse(day + 'T00:00:00+09:00');
const at = (hour: number) => new Date(midnight + hour * 3_600_000).toISOString();
const timeline = Array.from({ length: 24 }, (_, hour) => ({
  targetStartAt: at(hour), targetEndAt: at(hour + 1), expectedPassengers: hour === 7 ? 2100 : 100,
}));
const queue = {
  terminal: 'T1', zone: 'DG3_W', waitTimeMinutes: 19,
  observedAt: day + 'T20:36:00+09:00', freshness: 'LIVE',
};
const props: ComponentProps<typeof DepartureOverview> = {
  lang: 'ko', day, now: Date.parse(at(20)) + 40 * 60_000, scope: 'all', pending: false,
  passengers: 4400, forecastHref: '/ko/airport?terminal=all#airport-forecast-title',
  forecastAt: at(5), timeline, queues: [queue, { ...queue, terminal: 'T2', zone: 'DG1_A', waitTimeRaw: '60+' }],
};
const render = (overrides: Partial<typeof props> = {}) =>
  renderToStaticMarkup(createElement(DepartureOverview, { ...props, ...overrides }));

test('forecast uses the verified total, KST hours and a separate transfer disclaimer', () => {
  const html = render();
  assert.match(html, /4,400/);
  assert.match(html, /환승 제외/);
  assert.match(html, /12\/12 05:00 수집/);
  assert.match(html, /07:00–08:00/);
  assert.match(html, /2,100/);
  assert.equal((html.match(/data-peak=/g) ?? []).length, 24);
  assert.match(html, /#airport-forecast-title/);
  for (const bands of [timeline.slice(1), [...timeline.slice(1), timeline[0]], [...timeline.slice(0, 23), { ...timeline[23], expectedPassengers: -1 }]]) {
    const partial = render({ timeline: bands });
    assert.match(partial, /4,400/);
    assert.doesNotMatch(partial, /departure-chart|departure-peak/);
  }
});

test('observations keep lower bounds and link to the right hall, including the shared concourse queue', () => {
  const html = render();
  assert.match(html, /19분/);
  assert.match(html, /60\+분/);
  assert.ok(html.indexOf('19분') < html.indexOf('60+분')); // T1, then T2 in terminal order
  assert.match(html, /20:36 관측/);
  assert.match(html, /terminal=T2&amp;date=2026-12-12#airport-checkpoints-title/);
  const concourse = render({ scope: 'CONCOURSE' });
  assert.match(concourse, /terminal=T1&amp;date=2026-12-12#airport-checkpoints-title/);
  assert.doesNotMatch(concourse, /60\+/);
  assert.doesNotMatch(render({ scope: 'T2' }), /19분/);
});

test('pending, missing, expired or conflicting data never create apparent zeroes', () => {
  const pending = render({ pending: true });
  assert.match(pending, /aria-busy="true"/);
  assert.doesNotMatch(pending, /4,400|departure-chart|60\+/);
  for (const html of [
    render({ passengers: null, queues: [] }),
    render({ passengers: null, now: props.now + 21 * 60_000 }),
    render({ passengers: null, queues: [queue, { ...queue, waitTimeMinutes: 21 }] }),
    render({ passengers: null, isToday: false }),
  ]) {
    assert.doesNotMatch(html, /checkpoint-list|departure-reading|departure-chart|19분|60\+/);
    assert.match(html, /자료 미확인/);
    assert.match(html, /항공편 검색/);
  }
  assert.doesNotMatch(render({ passengers: null }), /departure-peak|departure-reading/);
});

test('all non-Korean views localize the summary and preserve their destination language', () => {
  for (const lang of ['en', 'ja', 'zh'] as const) {
    const html = render({ lang });
    assert.doesNotMatch(html, /[가-힣]/);
    assert.ok(html.includes('/' + lang + '/airport?terminal=T2'));
  }
});

test('flight search uses terminal-filtered records, KST, unknown gates and precise country filters', () => {
  const flight = (iata: string, hour: number, flightNumber: string): MapFlight => {
    const destination = destinationOf(iata);
    return {
      id: flightNumber, flightNumber, airline: null, destinationCode: iata,
      destination, group: destination?.group ?? 'UNKNOWN',
      scheduledAt: at(hour), building: 'T1', gate: null, side: 'UNVERIFIED',
      status: 'scheduled', position: null, day: 'SERVICE_DATE',
    };
  };
  const departures = [flight('NRT', 11, 'KE99'), flight('PVG', 7, 'KE88'), flight('HND', 9, 'KE77')];
  const search = (initialCountry?: string) => renderToStaticMarkup(createElement(GlanceSearch, {
    lang: 'ko', departures, initialCountry, scopeLabel: 'T1 본관', collectedAt: at(15), pending: false,
  }));
  assert.match(search(), /3편.*07:00.*KE88.*09:00.*KE77.*11:00.*KE99/);
  assert.match(search('JP'), /2편.*KE77.*게이트 —.*KE99.*15:00 KST/);
  assert.doesNotMatch(search('JP'), /KE88/);
  assert.match(search('US'), /일치하는 출발편이 없습니다/);
});
