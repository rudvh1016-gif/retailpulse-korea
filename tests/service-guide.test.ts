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

test('the public introduction connects the dated example to KORETAIL and its sources without JavaScript',()=>{
  const [head,body]=html.split('</head>');
  const canonical='https://koretaildata.com/service-guide';
  const title=head.match(/<title>([^<]+)<\/title>/)?.[1]??'';
  const meta=(key:string)=>Array.from(head.matchAll(/<meta\s+[^>]+>/g),m=>m[0])
    .filter(tag=>tag.includes('property="'+key+'"')||tag.includes('name="'+key+'"'))
    .map(tag=>tag.match(/content="([^"]+)"/)?.[1]);
  assert.match(title,/코리테일 KORETAIL.*인천공항/);
  assert.deepEqual(Array.from(head.matchAll(/<link rel="canonical" href="([^"]+)"/g),m=>m[1]),[canonical]);
  assert.deepEqual(meta('og:url'),[canonical]);
  assert.deepEqual(meta('og:site_name'),['코리테일 KORETAIL']);
  assert.deepEqual(meta('og:image:type'),['image/png']);
  assert.deepEqual(meta('og:image'), ['https://koretaildata.com/og-kori-20261222.png']);
  assert.deepEqual(meta('og:image:width'), ['1200']);
  assert.deepEqual(meta('og:image:height'), ['600']);
  assert.ok(head.includes('rel="icon" href="/icon-192-20261216.png"'));
  assert.deepEqual(meta('twitter:card'),['summary']);
  assert.deepEqual(meta('twitter:image'),meta('og:image'));
  const [description]=meta('description');
  assert.match(description??'',/코리테일.*예시/);
  for(const key of ['og','twitter']){
    assert.deepEqual(meta(key+':title'),[title]);
    assert.deepEqual(meta(key+':description'),[description]);
  }
  const page=JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]+?)<\/script>/)?.[1]??'null');
  assert.equal(page['@type'],'WebPage');
  assert.equal(page.url,canonical);
  assert.equal(page.name,title);
  assert.equal(page.image,meta('og:image')[0]);
  assert.equal(page.description,description);
  assert.equal(page.isPartOf['@id'],'https://koretaildata.com/#website');
  assert.equal(page.isPartOf.name,'KORETAIL');
  assert.equal(page.isPartOf.alternateName,'코리테일');
  assert.match(body,/코리테일 KORETAIL/);
  assert.match(body,/href="\/ko\/about"/);
  assert.match(body,/href="\/ko\/airport-guides\/departure-wait"/);
  assert.match(body,/href="\/ko"/);
  assert.doesNotMatch(body,/href="\/ko\?entry=/);
  for (const path of ['/ko','/ko/about','/ko/airport','/ko/airport-guides/departure-wait','/ko/airport-guides/monthly-passengers']) {
    assert.ok(page.relatedLink.includes('https://koretaildata.com'+path));
    assert.ok(body.includes('href="'+path+'"'));
  }
});
