// Local Worker compatibility. Existing Wrangler/Vite tools only.
// No account, remote binding, Worker publication or network API is needed.
import { build } from 'esbuild';
import { Miniflare } from './helpers/miniflare.mjs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const bundled = await build({
  stdin:{ resolveDir:process.cwd(), contents:`
    import { decodeReceipt } from './lib/history-reader';
    export default { async fetch(request) {
      try {
        const rows = await decodeReceipt(await request.json(), 'flights');
        return Response.json({ n:rows.length, last:rows.at(-1).id });
      } catch { return new Response(null,{status:422}); }
    }};
  ` }, bundle:true, format:'esm', platform:'browser', write:false,
});
const worker = new Miniflare({ modules:true, script:bundled.outputFiles[0].text, compatibilityDate:'2026-01-01' });
try {
  const raw = JSON.stringify({ keys:['id','value'], values:Array.from({length:2000},(_,i)=>[String(i),'가'.repeat(300)]) });
  const receipt = { role:'flights', n:2000, sha:createHash('sha256').update(raw).digest('hex'), payload:gzipSync(raw).toString('base64') };
  const read = data => worker.dispatchFetch('https://local.invalid/', { method:'POST',body:JSON.stringify(data) });
  assert.deepEqual(await (await read(receipt)).json(),{n:2000,last:'1999'});
  for (const invalid of [{sha:'invalid'},{role:'weather'},{n:2001},{payload:gzipSync('a'.repeat(3_000_001)).toString('base64')}]) {
    assert.equal((await read({...receipt,...invalid})).status,422);
  }
  console.log('workerd history decode and malformed/oversize rejection passed');
} finally {
  await worker.dispose();
}
