import {gateSnapshot,commuteGates} from '../lib/commute-data';
import {kstDayOf} from '../lib/kst';
import {validDutyFreeRecent,type DutyFreeRecent} from '../lib/duty-free-recent';
import {DUTY_FREE_CACHE_KEY,validDutyFreeSnapshot,dutyFreeDatedPresentation} from '../lib/duty-free-exchange';
import {readStoredJson} from '../lib/read-stored-json';
import {loadFlights} from './flights-client';
import {commutePresets} from '../lib/shift-presets';

export async function loadCommute(kind:string,recent?:DutyFreeRecent,localOnly=false){
 const day=kstDayOf(new Date().toISOString());
 let storage:Storage|undefined;
 try{storage=window.localStorage;}catch{/* blocked storage */}
 const [flights,rates]=await Promise.all([
  localOnly||kind!=='store'?undefined:loadFlights(day).catch(()=>undefined),
  kind!=='brief'?null:recent??(localOnly?null:readStoredJson<unknown>('/api/live/duty-free-exchange/recent',{cache:'no-store'},7000).catch(()=>null))
 ]);
 const schedule=gateSnapshot(day,flights?.status==='OK'?flights.payload:undefined,kind==='store'?storage:undefined);
 const days=validDutyFreeRecent(rates)&&rates.asOfDateKst===day?rates.days:[];
 let krw=days[6]?.krwPerUsd??null,verifiedAt=days[6]?.verifiedAt??'';
 try{
  const cache=kind==='brief'?JSON.parse(storage?.getItem(DUTY_FREE_CACHE_KEY)||'null'):null;
  if(validDutyFreeSnapshot(cache)){
   const row=dutyFreeDatedPresentation(cache,Date.now()).at(-1);
   if(row&&(!verifiedAt||Date.parse(row.verifiedAt)>Date.parse(verifiedAt))){
    verifiedAt=row.verifiedAt;
    if(row.current&&row.serviceDateKst===day)krw=row.krwPerUnit;
   }
  }
 }catch{/* use only validated recent records */}
 return {day,schedule,gateNumbers:commuteGates,days,krw,verifiedAt,presets:commutePresets};
}
