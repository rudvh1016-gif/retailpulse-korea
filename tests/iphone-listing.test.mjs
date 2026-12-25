import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const listing = JSON.parse(readFileSync(new URL('../docs/app-store/iphone-ko.json',import.meta.url),'utf8'));

// Apple's platform-version limits use UTF-8 bytes for keywords and review notes.
// Counting just the characters of the original Korean keyword list missed 107 bytes.
test('iPhone listing fits App Store Connect and points to the two public routes',()=>{
  for (const field of ['name','subtitle']) assert.ok(listing[field].trim() && [...listing[field]].length<=30);
  assert.ok(listing.description.trim() && [...listing.description].length<=4000);
  assert.ok(listing.keywords.split(',').every(word=>[...word.trim()].length>2));
  assert.ok(Buffer.byteLength(listing.keywords)<=100);
  assert.ok(listing.review.notes.trim() && Buffer.byteLength(listing.review.notes)<=4000);
  assert.equal(listing.supportUrl,'https://koretaildata.com/support');
  assert.equal(listing.privacyPolicyUrl,'https://koretaildata.com/privacy/iphone');
});
