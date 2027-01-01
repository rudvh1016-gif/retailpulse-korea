import {shiftExchangeDate} from '../lib/duty-free-exchange';

// Public date-specific CSV download from https://www.koreaexim.go.kr/wg/HPHKWG057M01.
// Keep this independent of D1, the shop collector, and all client-side paths.
export async function readEximCsv(date:string,request:typeof fetch=fetch):Promise<string>{
  if(!shiftExchangeDate(date,0))throw Error('INVALID_DAY');
  const response=await request('https://www.koreaexim.go.kr/site/program/financial/exchangeCsvdown',{
    method:'POST',body:new URLSearchParams({searchdate:date}),redirect:'error',
    signal:AbortSignal.timeout(5000),
  });
  const mime=response.headers.get('content-type')?.split(';')[0].toLowerCase().trim();
  const limit=64*1024;
  if(!response.ok||!response.body||!['application/octet-stream','text/csv'].includes(mime??'')
    ||Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    throw Error('EXIM_DOWNLOAD_FAILED');
  }
  const reader=response.body.getReader(),decoder=new TextDecoder('euc-kr',{fatal:true});
  let size=0,csv='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)return csv+decoder.decode();
      size+=value.byteLength;
      if(size>limit)throw Error('EXIM_OVERSIZE');
      csv+=decoder.decode(value,{stream:true});
    }
  }finally{
    await reader.cancel();
    reader.releaseLock();
  }
}

export function parseEximUsd(csv:string,date:string):number|null{
  const [title,asOf,header,...rows]=csv.trim().split(/\r?\n/);
  const columns=header?.split(',');
  if(title!=='환율정보'||asOf!=='기준일 : '+date||columns?.length!==8||
    columns[0]!=='통화'||columns[6]!=='서울외국환중개 매매기준율')throw Error('EXIM_FORMAT');
  if(rows.length===1&&rows[0]==='해당일('+date+')의 환율정보가 존재하지 않습니다.')return null;
  const usd=rows.filter(row=>row.startsWith('USD,'));
  const cells=usd[0]?.split(',');
  if(usd.length!==1||cells.length!==columns.length||cells[1]!=='미국 달러'||
    !/^\d{1,6}(?:\.\d+)?$/.test(cells[6]))throw Error('EXIM_USD');
  // Customs notice art. 27(4). Drop digits after the second decimal before numeric conversion.
  const [won,fraction='']=cells[6].split('.');
  const rate=Number(won+'.'+fraction.slice(0,2));
  if(!(rate>0))throw Error('EXIM_USD');
  return rate;
}

export async function compareDutyFreeRate(day:string,observed:number,read:(date:string)=>Promise<string>=readEximCsv){
  if(!shiftExchangeDate(day,0)||!Number.isFinite(observed)||observed<=0)throw Error('INVALID_OBSERVATION');
  // Look back only on an explicit dated no-publication record. Never skip a broken response.
  for(let age=1;age<=10;age++){
    const publication=shiftExchangeDate(day,-age)!;
    const calculated=parseEximUsd(await read(publication),publication);
    if(calculated!==null)return {day,publication,observed,calculated,status:observed===calculated?'MATCH':'DIFFERENT'};
  }
  throw Error('NO_RECENT_PUBLICATION');
}

// Use the existing collector lease and snapshot. No reads or retries on hourly no-ops.
export async function checkChangedDutyFreeRate(
  outcomes:ReadonlyArray<{vendor:string;status:string;changedCurrentDay?:string|null}>,
  today:{serviceDateKst:string;krwPerUnit:number}|undefined,
  read:(date:string)=>Promise<string>=readEximCsv,
){
  if(!today||!outcomes.some(row=>row.vendor==='shilla'&&row.status==='SUCCESS'&&row.changedCurrentDay===today.serviceDateKst))return null;
  try{
    return await compareDutyFreeRate(today.serviceDateKst,today.krwPerUnit,read);
  }catch{
    // Do not propagate provider content/errors or affect the primary collector exit status.
    return {day:today.serviceDateKst,status:'UNAVAILABLE'};
  }
}
