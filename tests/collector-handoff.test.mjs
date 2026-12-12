import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionHandoff, weatherAttemptLimit } from '../lib/congestion-retry.ts';

const a4 = ['airport_congestion','airport_congestion_t2'];
const timeout = source => ({source, status:'ERROR', providerRequests:1, detail:'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=1'});
const success = source => ({source, status:'SUCCESS'});

test('handoff requires a complete result set and covers every failed terminal',()=>{
 const [t1,t2]=a4.map(timeout);
 assert.equal(collectionHandoff('realtime',[t1,t2],1),a4.join(','));
 assert.equal(collectionHandoff('realtime',[success(a4[0]),t2],1),a4[1]);
 for(const results of [[t1],[t1,t1],[t1,{...t2,providerRequests:undefined}],[t1,{...t2,status:'NEEDS_KEY'}],[t1,{...t2,detail:'failureClass=AUTH'}],
   [t1,{...t2,status:'PARTIAL'}],[t1,{...t2,detail:t2.detail+' retryDeferred=true'}],a4.map(success)]) {
   assert.equal(collectionHandoff('realtime',results,1),'');
 }
 assert.equal(collectionHandoff('realtime',[t1,t2],2),'');
 assert.equal(collectionHandoff(undefined,[t1,t2],1),'');
});

test('weather redistributes the existing primary budget and terminates both ladders',()=>{
 for(const [source,limits] of [['weather',[2,1]],['weather_recovery',[2,2,3]]]){
   assert.deepEqual(limits.map((_,i)=>weatherAttemptLimit(source,i+1)),limits);
   for(const attempt of [1,2,3]){
     const row={source,status:'ERROR',providerRequests:2,detail:'grids ok 0/1; failed grid 60,127: failureClass=TIMEOUT'};
     assert.equal(collectionHandoff('weather',[row],attempt),attempt<limits.length?'true':'');
     for(const detail of ['failureClass=AUTH','failureClass=HTTP httpStatus=429','failureClass=TIMEOUT retryDeferred=true','failureClass=SCHEMA','']) {
       assert.equal(collectionHandoff('weather',[{...row,detail:'grids ok 0/1; '+detail}],attempt),'');
     }
   }
 }
});

test('daily restart is restricted to the exact pre-storage population change',()=>{
 const row={source:'airport_recent',status:'ERROR',detail:'failureStage=FETCH failureClass=VALIDATION causeCode=A1_TODAY_POPULATION_CHANGED_PAGE_75 attempts=1 elapsedMs=0 retryExhausted=false'};
 assert.equal(collectionHandoff('daily',[row,success('airport_enrichment')],1),'true');
 assert.equal(collectionHandoff('daily',[row,timeout('airport_enrichment')],1),'');
 assert.equal(collectionHandoff('daily',[row],2),'');
 assert.equal(collectionHandoff('daily',[{...row,detail:row.detail.replace('FETCH','STORE')}],1),'');
 assert.equal(collectionHandoff('daily',[timeout('airport_recent')],1),'');
});

test('A5 delegates only a completely failed, transient first or second attempt', () => {
  const failed = 'failureClass=NETWORK causeCode=UND_ERR_CONNECT_TIMEOUT attempts=2';
  for (const [source, dates] of [['airport_passenger_forecast', ['0', '1']], ['airport_passenger_forecast_recovery', ['1']]]) {
    const detail = `mode=PRIMARY; selectdates ${dates}; requests 4; normalized rows 0; changed rows 0; storage writes 0; coverage unavailable; failed ${dates.map(d => 'selectdate=' + d + ': ' + failed).join(' | ')}`;
    const row = { source, detail, status: 'ERROR', providerRequests: 4 };
    for (const attempt of [1, 2, 3]) {
      assert.equal(collectionHandoff('forecast', [row], attempt), attempt < 3 ? 'true' : '');
    }
    assert.equal(collectionHandoff('forecast', [row, row], 1), '');
    for (const change of [{ source: 'weather' }, { providerRequests: 0 }, { status: 'PARTIAL' },
      { detail: detail.replace('rows 0', 'rows 24') }, { detail: detail.replace('storage writes 0', 'storage writes 1') },
      { detail: detail.replace(failed, 'unknown') }, { detail: detail.replace(failed, 'failureClass=AUTH') },
      { detail: detail.replace(failed, 'failureClass=HTTP httpStatus=429') },
      { detail: detail.replace('unavailable', 'd1ReadFailed=true') }, { detail: detail + ' retryDeferred=true' },
      { detail: detail + ' | row: invalid' }, { detail: detail.replace('selectdate=1', 'selectdate=0') }]) {
      assert.equal(collectionHandoff('forecast', [{ ...row, ...change }], 1), '', JSON.stringify(change));
    }
  }
});
