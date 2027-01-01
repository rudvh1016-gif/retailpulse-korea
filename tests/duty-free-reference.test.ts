import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkChangedDutyFreeRate, compareDutyFreeRate, parseEximUsd, readEximCsv} from '../scripts/duty-free-reference';

const header='통화,국명,전신환(송금)받으실때,전신환(송금)보내실때,매매기준율,장부가격,서울외국환중개 매매기준율,서울외국환중개 장부가격';
const csv=(day:string,rate:string|null)=>[
  '환율정보','기준일 : '+day,header,
  rate===null?'해당일('+day+')의 환율정보가 존재하지 않습니다.':'USD,미국 달러,0,0,1399,1399,'+rate+',1334',
].join('\n');

test('ten KST sale dates against independent bank publications including Christmas and New Year',async()=>{
  // Public daily USD column, Dec 22–31. Missing dates are explicitly dated no-publication rows.
  const published=['1337.2','1337.6','1338.2',null,null,null,'1335.4','1336.7','1332.8','1334.8'];
  const shop=[1337.2,1337.6,1338.2,1338.2,1338.2,1338.2,1335.4,1336.7,1332.8,1334.8];
  const dates=[22,23,24,24,24,24,28,29,30,31];
  for(const [i,observed] of shop.entries()){
    const day=i===9?'2027-01-01':'2026-12-'+(23+i);
    const result=await compareDutyFreeRate(day,observed,async date=>csv(date,published[Number(date.slice(-2))-22]));
    assert.deepEqual(result,{day,publication:'2026-12-'+dates[i],observed,calculated:observed,status:'MATCH'});
  }
});

test('use the named Seoul column, truncate rather than round and never mask a difference',async()=>{
  const d='2026-12-31';
  assert.equal(parseEximUsd(csv(d,'1334.809'),d),1334.8);
  assert.equal(parseEximUsd(csv(d,'1334.81').replaceAll('\n','\r\n'),d),1334.81);
  const r=await compareDutyFreeRate('2027-01-01',1334.81,async date=>csv(date,'1334.8'));
  assert.equal(r.status,'DIFFERENT');
  assert.equal(r.observed,1334.81);
});

test('malformed, wrong date or currency, duplicate, HTML and missing values are not holidays',()=>{
  const d='2026-12-31',valid=csv(d,'1334.8');
  for(const bad of ['','<html>',valid.replace(d,'2026-12-30'),valid.replace('USD','EUR'),
    valid.replace('서울외국환중개 매매기준율','매매기준율'),valid+'\n'+valid.split('\n')[3],
    ...['','0','-5','NaN','12.3.4','1334,8','1e3'].map(v=>csv(d,v)),
    csv(d,null).replace('해당일('+d+')','해당일(2026-12-30)')]){
    assert.throws(()=>parseEximUsd(bad,d));
  }
});

test('an unavailable source stops immediately and holiday lookback is bounded',async()=>{
  let calls=0;
  await assert.rejects(compareDutyFreeRate('2027-02-29',1337,async()=>{calls++;return '';}));
  assert.equal(calls,0);
  await assert.rejects(compareDutyFreeRate('2026-12-31',1337,async()=>{calls++;throw Error('network');}));
  assert.equal(calls,1);
  calls=0;
  await assert.rejects(compareDutyFreeRate('2026-12-31',1337,async d=>{calls++;return csv(d,null);}));
  assert.equal(calls,10);
});

test('public CSV form uses only a date and never follows a redirect or accepts error responses',async()=>{
  const day='2026-12-31';
  const request:typeof fetch=async(url,options)=>{
    assert.equal(String(url),'https://www.koreaexim.go.kr/site/program/financial/exchangeCsvdown');
    assert.equal(options?.method,'POST');
    assert.equal(String(options?.body),'searchdate='+day);
    assert.equal(options?.redirect,'error');
    return new Response(new Uint8Array([0xc8,0xaf,0xc0,0xb2]),{headers:{'content-type':'application/octet-stream'}});
  };
  assert.equal(await readEximCsv(day,request),'환율');
  const binary={headers:{'content-type':'application/octet-stream'}};
  for(const response of [new Response('forbidden',{status:403}),new Response('busy',{status:429}),
    new Response('<html/>'),new Response(new Uint8Array(65537),binary),new Response(new Uint8Array([0xc8]),binary)]){
    await assert.rejects(readEximCsv(day,async()=>response));
  }
});

test('only a changed successful shop day starts a read-only comparison, including during outages',async()=>{
  const today=Object.freeze({serviceDateKst:'2027-01-01',krwPerUnit:1334.8});
  const ok={vendor:'shilla',status:'SUCCESS',changedCurrentDay:today.serviceDateKst};
  let calls=0;
  const read=async()=>{calls++;throw Error('private error detail');};
  for(const outcome of [{...ok,changedCurrentDay:'2026-12-31'},{...ok,changedCurrentDay:null},{...ok,status:'SUPERSEDED'},
    {...ok,status:'SKIPPED_NOT_DUE'},{...ok,status:'ERROR'},{...ok,vendor:'shinsegae'}]){
    assert.equal(await checkChangedDutyFreeRate([outcome],today,read),null);
  }
  assert.equal(await checkChangedDutyFreeRate([ok],undefined,read),null);
  assert.equal(calls,0);
  assert.deepEqual(await checkChangedDutyFreeRate([ok],today,read),{day:'2027-01-01',status:'UNAVAILABLE'});
  assert.equal(calls,1);
  assert.equal((await checkChangedDutyFreeRate([ok],today,async d=>csv(d,'1334.80')))?.status,'MATCH');
  assert.equal((await checkChangedDutyFreeRate([ok],today,async d=>csv(d,'1334.81')))?.status,'DIFFERENT');
});
