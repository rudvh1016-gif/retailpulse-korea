import {dutyFreeRetryAfter, kstExchangeDate, shiftExchangeDate} from '../lib/duty-free-exchange';
import {claimDutyFreeEximAttempt, saveDutyFreeEximFailure, saveDutyFreeEximSuccess} from '../lib/duty-free-exim-store';

class EximFailure extends Error {
  constructor(readonly code:string, readonly blocked=true, readonly retryAfter:string|null=null) {
    super(code);
  }
}

// Public date-specific CSV download from https://www.koreaexim.go.kr/wg/HPHKWG057M01.
// The collector never sends credentials, follows redirects or logs the provider's response.
export async function readEximCsv(date:string,request:typeof fetch=fetch):Promise<string>{
  if(!shiftExchangeDate(date,0))throw Error('INVALID_DAY');
  const response=await request('https://www.koreaexim.go.kr/site/program/financial/exchangeCsvdown',{
    method:'POST',body:new URLSearchParams({searchdate:date}),redirect:'error',
    signal:AbortSignal.timeout(5000),
  });
  const mime=response.headers.get('content-type')?.split(';')[0].toLowerCase().trim();
  const limit=64*1024;
  if(response.status!==200||!response.body||!['application/octet-stream','text/csv'].includes(mime??'')
    ||Number(response.headers.get('content-length'))>limit){
    try{await response.body?.cancel();}catch{/* Preserve the original status and cooldown. */}
    const code=response.status===200?'EXIM_DOWNLOAD_FAILED':'HTTP_'+response.status;
    throw new EximFailure(code,response.status<500&&response.status!==429,response.headers.get('retry-after'));
  }
  const reader=response.body.getReader(),decoder=new TextDecoder('euc-kr',{fatal:true});
  let size=0,csv='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done){
        try{return csv+decoder.decode();}catch{throw new EximFailure('EXIM_ENCODING');}
      }
      size+=value.byteLength;
      if(size>limit)throw new EximFailure('EXIM_OVERSIZE');
      try{csv+=decoder.decode(value,{stream:true});}catch{throw new EximFailure('EXIM_ENCODING');}
    }
  }finally{
    try{await reader.cancel();}catch{/* No retry in this attempt. */}
    reader.releaseLock();
  }
}

export function parseEximUsd(csv:string,date:string):number|null{
  const [title,asOf,header,...rows]=csv.trim().split(/\r?\n/);
  const columns=header?.split(',');
  if(title!=='환율정보'||asOf!=='기준일 : '+date||columns?.length!==8||
    columns[0]!=='통화'||columns[6]!=='서울외국환중개 매매기준율')throw new EximFailure('EXIM_FORMAT');
  if(rows.length===1&&rows[0]==='해당일('+date+')의 환율정보가 존재하지 않습니다.')return null;
  const usd=rows.filter(row=>row.startsWith('USD,'));
  const cells=usd[0]?.split(',');
  if(usd.length!==1||cells.length!==columns.length||cells[1]!=='미국 달러'||
    !/^\d{1,6}(?:\.\d+)?$/.test(cells[6]))throw new EximFailure('EXIM_USD');
  // Customs notice art. 27(4). Drop digits after the second decimal before numeric conversion.
  const [won,fraction='']=cells[6].split('.');
  const rate=Number(won+'.'+fraction.slice(0,2));
  if(!(rate>0))throw new EximFailure('EXIM_USD');
  return rate;
}

export async function calculateDutyFreeRate(day:string,read:(date:string)=>Promise<string>=readEximCsv){
  if(!shiftExchangeDate(day,0))throw Error('INVALID_DAY');
  // Look back only on an explicit dated no-publication record. Never skip a broken response.
  for(let age=1;age<=10;age++){
    const publication=shiftExchangeDate(day,-age)!;
    const calculated=parseEximUsd(await read(publication),publication);
    if(calculated!==null)return {day,publication,calculated};
  }
  throw new EximFailure('NO_RECENT_PUBLICATION');
}

export async function collectDutyFreeExim(
  db:Pick<D1Database,'prepare'|'batch'>,
  options:{now?:()=>Date;read?:(date:string)=>Promise<string>}={},
){
  const clock=options.now??(()=>new Date()), read=options.read??readEximCsv;
  const started=clock(), day=kstExchangeDate(started.getTime())!;
  const lease=crypto.randomUUID(), vendor='koreaexim';
  let claimed=false, providerRequests=0;
  try{
    claimed=await claimDutyFreeEximAttempt(db,started,lease);
    if(!claimed)return [{vendor,status:'SKIPPED_NOT_DUE',providerRequests,changedRows:0}];
    const reference=await calculateDutyFreeRate(day,async date=>{
      if(kstExchangeDate(clock().getTime())!==day)throw new EximFailure('EXIM_DATE_ROLLOVER',false);
      providerRequests++;
      return read(date);
    });
    const verifiedAt=clock();
    if(kstExchangeDate(verifiedAt.getTime())!==day)throw new EximFailure('EXIM_DATE_ROLLOVER',false);
    const saved=await saveDutyFreeEximSuccess(db,reference,verifiedAt,lease);
    return [{vendor,status:saved?'SUCCESS':'SUPERSEDED',providerRequests,changedRows:saved?1:0}];
  }catch(error){
    if(!claimed)return [{vendor,status:'ERROR',providerRequests,errorCode:'STORAGE_UNAVAILABLE',changedRows:0}];
    const failure=error instanceof EximFailure?error:new EximFailure('NETWORK_OR_STORAGE_ERROR',false);
    const now=clock(), retryAfter=dutyFreeRetryAfter(failure.retryAfter,now.getTime());
    const recorded=await saveDutyFreeEximFailure(db,now,lease,failure.code,failure.blocked,retryAfter).catch(()=>false);
    return [{vendor,status:recorded&&failure.blocked?'BLOCKED':'ERROR',providerRequests,errorCode:failure.code,changedRows:0}];
  }
}
