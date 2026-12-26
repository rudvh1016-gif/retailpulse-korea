import assert from 'node:assert/strict';
import test from 'node:test';
import {reportProductionD1StorageHeadroom} from '../scripts/report-d1-storage-headroom';

for (const failure of ['timeout','missing size','403','continued outage']) {
 test('D1 capacity probe isolates '+failure+' to one binding', async t=>{
  const prev=process.env.CLOUDFLARE_D1_WRITE_TOKEN,fetcher=globalThis.fetch;
  process.env.CLOUDFLARE_D1_WRITE_TOKEN='fixture';
  t.after(()=>{globalThis.fetch=fetcher;if(prev===undefined)delete process.env.CLOUDFLARE_D1_WRITE_TOKEN;else process.env.CLOUDFLARE_D1_WRITE_TOKEN=prev;});
  const calls=new Map();
  globalThis.fetch=async (url,init)=>{
    assert.equal(JSON.parse(init.body).batch[0].sql,'SELECT 1 AS ok');
    const count=(calls.get(url)??0)+1;
    calls.set(url,count);
    const second=Array.from(calls.keys()).indexOf(url)===1;
    let size_after=second?30_000_000:481_000_000;
    if(second&&(count===1||failure==='continued outage')){
      if(failure==='403')return new Response('',{status:403});
      if(failure==='missing size')size_after=undefined;
      else throw new DOMException('timeout','TimeoutError');
    }
    return Response.json({success:true,result:[{success:true,results:[{ok:1}],meta:{rows_read:1,rows_written:0,size_after}}]});
  };
  const [db,overflow]=await reportProductionD1StorageHeadroom();
  assert.equal(db.remainingBytes,19_000_000);
  assert.deepEqual([...calls.values()],[1,failure==='403'?1:2]);
  assert.equal(overflow.remainingBytes,failure==='403'||failure==='continued outage'?null:470_000_000);
 });
}
