import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {formatChangeRate} from '../lib/change-rate';

const html = readFileSync('public/service-guide.html','utf8');

test('the dated example uses the same signed airport growth as the live site',()=>{
  // 2026-12-16 departures vs the 30 included days of November. See docs/SERVICE_GUIDE.md.
  const samples = [['일본',163,4862],['중국',119,3629],['베트남',50,1456]] as const;
  const rows=Array.from(html.matchAll(/<tr>([\s\S]*?)<\/tr>/g),m=>m[1]).slice(1);
  assert.equal(rows.length,samples.length);
  for(const [index,[country,flights,total]] of samples.entries()){
    const rate=(flights/(total/30)-1)*100;
    const row=rows[index];
    assert.ok(row.includes('data-direction="'+(rate>0?'up':'down')+'"'));
    assert.equal(row.replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim(),
      [country,flights+'편',formatChangeRate(rate)].join(' '));
  }
});
