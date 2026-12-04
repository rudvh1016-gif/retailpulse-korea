import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

test('small derived fallback is versioned and the shared preload is an official Pretendard subset',()=>{
 const bytes=readFileSync('public/fonts/koretail-sans-variable.woff2'),hash=createHash('sha256').update(bytes).digest('hex');
 const css=readFileSync('app/globals.css','utf8'),source=readFileSync('app/shell-font-preload.ts','utf8');
 const match=css.match(/font-family:\s*"KORETAIL Sans Variable";\s*src:\s*url\("([^"]+)"\)/);assert.ok(match);
 const url=new URL(match[1],'https://example.org');assert.equal(url.pathname,'/fonts/koretail-sans-variable.woff2');assert.equal(url.searchParams.get('v'),hash.slice(0,12));
 const slices=JSON.parse(readFileSync('tests/fixtures/pretendard-slices.json','utf8'));
 const paths=[...source.matchAll(/'(\/fonts\/pretendard\/[^']+)'/g)].map(match=>match[1]);
 assert.equal(paths.length,2);
 for(const path of paths){
  assert.ok(css.includes('url("'+path+'") format("woff2")'));
  const slice=readFileSync('public'+path);
  assert.equal(createHash('sha256').update(slice).digest('hex'),slices[path.split('/').at(-1)]);
  assert.ok(slice.length<45_000);
 }
 assert.match(css,/--font-ui:\s*"Pretendard Variable"/);
 assert.equal([...css.matchAll(/@font-face\s*\{([^}]+)\}/g)].filter(face=>/font-family:\s*"KORETAIL Sans Variable"/.test(face[1])).length,1);
 assert.ok(bytes.length<300_000);
});
