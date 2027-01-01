import assert from 'node:assert/strict';
import {test} from 'node:test';
import {offlinePrivacyText} from '../native/iphone/privacy-text.mjs';
import {serviceDocument} from '../lib/service-documents.ts';

test('the bundled iPhone notice preserves all paragraphs and references with no active markup',async()=>{
  const html=await (await serviceDocument('iphone-privacy',null,'help@gmail.com','공개 담당자')).text();
  const text=offlinePrivacyText(html);
  assert.doesNotMatch(text,/[<>]/);
  const main=html.split('<main id="content">')[1].split('</main>')[0];
  for (const [,label] of main.matchAll(/>([^<>]+)</g)) {
    if (label.trim()) assert.ok(text.includes(label.trim()),label);
  }
  for (const [,href] of main.matchAll(/href="([^"]+)"/g)) {
    assert.ok(text.includes(href.replace(/^mailto:/,'')),href);
  }
  assert.throws(()=>offlinePrivacyText(html.replace('<h1>', '<img src="unknown"><h1>')));
  for(const args of [['privacy',null,'help@gmail.com','공개 담당자'],['iphone-privacy',null,null,null]]) {
    const page=await (await serviceDocument(...args)).text();
    assert.throws(()=>offlinePrivacyText(page));
  }
});
