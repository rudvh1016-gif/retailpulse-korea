import {test} from 'node:test';
import assert from 'node:assert/strict';
import {airportSectionRoute, setAirportSectionQuery} from '../lib/airport-section-route.ts';

test('direct links open each section and retain the selected date and terminal when changed', () => {
  for (const section of ['arrivals', 'flights', 'history', 'stores', 'now']) {
    const query = new URLSearchParams('date=2026-12-04&terminal=T2&section=flights');
    setAirportSectionQuery(query, section);
    assert.equal(query.get('date'), '2026-12-04');
    assert.equal(query.get('terminal'), 'T2');
    assert.equal(query.get('section'), section === 'now' ? null : section === 'stores' ? 'mystore' : section);
    assert.deepEqual(airportSectionRoute(query, '', 'T2'), {section, concourse:false});
  }
});

test('legacy facilities links and the unrecognized-section fallback keep their existing targets', () => {
  assert.equal(airportSectionRoute(new URLSearchParams(), '#mystore', 'all').section, 'stores');
  assert.equal(airportSectionRoute(new URLSearchParams('section=mystore'), '', 'T1').section, 'stores');
  for (const search of ['', 'section=unrecognized']) {
    assert.equal(airportSectionRoute(new URLSearchParams(search), '', 'T1').section, 'now');
  }
});

test('a saved concourse preference allows terminal detail links, explicit concourse links keep their own screen', () => {
  assert.deepEqual(airportSectionRoute(new URLSearchParams('section=arrivals'), '', 'CONCOURSE'),
    {section:'arrivals', concourse:false});
  for (const search of ['', 'section=mystore', 'building=CONCOURSE&section=flights']) {
    assert.equal(airportSectionRoute(new URLSearchParams(search), '', 'CONCOURSE').concourse, true);
  }
});
