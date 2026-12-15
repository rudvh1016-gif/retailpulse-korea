import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';

test('all destinations have local flags and all six displays cover international destinations', () => {
  const read = file => readFileSync(new URL('../' + file,import.meta.url),'utf8');
  const data = JSON.parse(read('config/airport-destinations.v1.json'));
  const codes = new Set(data.destinations.map(d=>d.country));
  const tiles = new Set(['JP','CN','VN','US']);
  const components = ['country-flag','country-flights','route-country-passengers',
    'glance-preview','zone-countries','destination-daily-changes'];
  for (const code of codes) {
    const icon = tiles.has(code) ? code + '.webp' : 'fallback/' + code.toLowerCase() + '.svg';
    assert.ok(existsSync(new URL('../public/images/airport-flags/' + icon,import.meta.url)),icon);
  }
  for (const name of components) {
    const component = read('app/airport-' + name + '.tsx');
    // These components currently keep local allowlists. Catch drift until the
    // lists can be replaced by a shared module without changing protected views.
    const lists = Array.from(component.matchAll(/'([A-Z]{2}(?: [A-Z]{2})+)'\.split\(' '\)/g),m=>m[1].split(' '));
    const mapped = new Set(lists.flat());
    for (const code of codes) {
      // The international overview and international route table omit domestic destinations.
      if (code==='KR' && (name==='glance-preview'||name==='route-country-passengers')) continue;
      if (tiles.has(code)) assert.ok(component.includes("'"+code+"'"),name+' missing '+code);
      else assert.ok(mapped.has(code),name+' missing '+code);
    }
  }
});
