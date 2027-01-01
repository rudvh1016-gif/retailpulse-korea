import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calculateDutyFreeRate, parseEximUsd, readEximCsv} from '../scripts/duty-free-reference';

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
    const result=await calculateDutyFreeRate(day,async date=>csv(date,published[Number(date.slice(-2))-22]));
    assert.deepEqual(result,{day,publication:'2026-12-'+dates[i],calculated:observed});
  }
});

test('use the named Seoul column and truncate without rounding',async()=>{
  const d='2026-12-31';
  assert.equal(parseEximUsd(csv(d,'1334.809'),d),1334.8);
  assert.equal(parseEximUsd(csv(d,'1334.81').replaceAll('\n','\r\n'),d),1334.81);
  assert.equal(parseEximUsd(csv(d,'1334.899'),d),1334.89);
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
  await assert.rejects(calculateDutyFreeRate('2027-02-29',async()=>{calls++;return '';}));
  assert.equal(calls,0);
  await assert.rejects(calculateDutyFreeRate('2026-12-31',async()=>{calls++;throw Error('network');}));
  assert.equal(calls,1);
  calls=0;
  await assert.rejects(calculateDutyFreeRate('2026-12-31',async d=>{calls++;return csv(d,null);}),/NO_RECENT_PUBLICATION/);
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

test('look back over an explicit holiday, never past a failed or misdated download',async()=>{
  const asked:string[]=[];
  await assert.rejects(calculateDutyFreeRate('2027-01-04',async d=>{
    asked.push(d);
    return d==='2027-01-03'?csv(d,null):csv('2026-12-31','1334.80');
  }),/EXIM_FORMAT/);
  assert.deepEqual(asked,['2027-01-03','2027-01-02']);
  const last=await calculateDutyFreeRate('2027-01-10',async d=>csv(d,d==='2026-12-31'?'1334.8':null));
  assert.deepEqual(last,{day:'2027-01-10',publication:'2026-12-31',calculated:1334.8});
});
