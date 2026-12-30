// This file also runs on the dependency-free production verifier.
function validBuckets(row,average){
  return Array.isArray(row)&&row.length===6&&row.every(n=>(average?Number.isFinite(n):Number.isSafeInteger(n))&&n>=0);
}
export function checkedHours(value,average=false) {
  if(!Array.isArray(value?.days)||value.days.length!==(average?2:3))return null;
  const days=value.days.map(pair=>({
    T1:validBuckets(pair?.T1,average)?pair.T1:null,
    T2:validBuckets(pair?.T2,average)?pair.T2:null,
  }));
  return days.some(row=>row.T1||row.T2)?days:null;
}

export function missingPanels(summary,hours,recent,now) {
  const date=offset=>new Date(now+9*3600000-offset*86400000).toISOString().slice(0,10);
  const issues=[], days=checkedHours(hours);
  const rows=Array.isArray(summary?.airport?.congestion)?summary.airport.congestion:[];
  for(const terminal of ['T1','T2']){
    const available=rows.some(r=>{
      if(r?.terminal!==terminal||r.freshness!=='LIVE'||r.collectionStatus!=='LIVE')return false;
      const zone=terminal==='T1'?/^(?:DG[2-5]_[EW]|[2-5][EW])$/:/^DG[12]_[ABCD]$/;
      if(!zone.test(r.zone))return false;
      const age=now-Date.parse(r.observedAt);
      const raw=String(r.waitTimeRaw??'').trim();
      return age>=0&&age<=20*60000&&(
        ((!raw||/^\d+$/.test(raw))&&Number.isFinite(r.waitTimeMinutes)&&r.waitTimeMinutes>=0)||
        /^(60\+|운영\s*안\s*함|미운영|운영\s*종료|closed|not\s*operating)$/i.test(raw));
    });
    if(!available)issues.push(terminal+'_CHECKPOINT');
    if(hours?.day!==date(1)||!days||days.some(row=>!row[terminal]))issues.push(terminal+'_HOURS');
  }
  if(recent?.asOfDateKst!==date(0)||recent.currency!=='USD'||!Array.isArray(recent.days)||recent.days.length!==7||
    recent.days.some((row,i)=>row?.date!==date(6-i))||!Number.isFinite(recent.days[6]?.krwPerUsd)||recent.days[6].krwPerUsd<=0)
    issues.push('DUTY_FREE_TODAY');
  return issues;
}
