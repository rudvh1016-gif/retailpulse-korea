import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('offline preview serves its primed live shell without intercepting APIs or other app routes', async () => {
  const scope='https://koretaildata.com/worker-preview/', handlers=new Map(), files=new Map();
  const shell={addAll:async items=>{for(const url of items) files.set(url,{text:()=>url});},match:request=>files.get(request.url)};
  const self={registration:{scope},addEventListener:(event,fn)=>handlers.set(event,fn),clients:{claim:async()=>{}},skipWaiting:async()=>{}};
  const caches={open:async()=>shell,keys:async()=>[],delete:async()=>true};
  const filename=new URL('../public/worker-preview/worker-preview-sw.js',import.meta.url);
  vm.runInNewContext(readFileSync(filename,'utf8'),{self, caches, URL, fetch:async()=>{throw new Error('offline')}});
  let pending;
  handlers.get('install')({waitUntil:task=>{pending=task;}});
  await pending;
  assert.equal(files.size,7);
  function response(url){let captured;handlers.get('fetch')({request:{url,method:'GET'},respondWith:task=>{captured=task;}});return captured;}
  assert.equal((await response(scope+'live.html')).text(),scope+'live.html');
  assert.equal(response(scope+'usability.html'),undefined);
  assert.equal(response('https://koretaildata.com/api/live/summary?date=2026-12-04'),undefined);
  assert.equal(response('https://koretaildata.com/ko'),undefined);
});
