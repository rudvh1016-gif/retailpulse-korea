import { departureMap, minuteOfDay, type MapFlightRow } from './airport-departure-map';
import positions from '../config/airport-gate-positions.v1.json' with { type: 'json' };
import { shiftKstDay } from './kst';

// Use the full official register, independent of today's departures.
// ICN 2026-12-17 map includes T2 291, beyond the general guide's upper bound.
const gatesOf = (building: keyof typeof positions.buildings) =>
 Object.keys(positions.buildings[building].gates).map(Number).sort((a,b)=>a-b);
export const commuteGates = {T1:gatesOf('T1'),T2:gatesOf('T2'),CONCOURSE:gatesOf('CONCOURSE')};

export type GateRow = [string, number, string, string, string, string, string];
export const gateKey = (row: GateRow) => JSON.stringify([row[3], row[2], row[4]]);
export const gateCache = 'koretail-commute-gates-v1';
export const storeKey = 'koretail-commute-v1';

// Keep one baseline and the most recent snapshot, only on this device.
// Passage through midnight or a failed/truncated response cannot create changes.
export function gateSnapshot(day: string, payload: {flights: MapFlightRow[]; basis?: string; retrievedAt?: string|null; truncated?: boolean;serviceDateKst?:string}|undefined, storage?: Pick<Storage,"getItem"|"setItem">) {
 const empty = {early: [] as GateRow[], late: [] as GateRow[], previous: '', latest: '', ok: false};
 let saved;
 try { saved = JSON.parse(storage?.getItem(gateCache) || 'null'); } catch { /* private mode */ }
 const stamp = payload?.retrievedAt;
 const sameDay = saved?.schema === 2 && saved.day === day && Number.isFinite(Date.parse(saved?.current?.at));
 const last = sameDay ? new Date(saved.current.at).toISOString() : '';
 if (!payload || payload.truncated || payload.serviceDateKst !== day || !stamp || !Number.isFinite(Date.parse(stamp)) || Date.parse(stamp)>Date.now()+60_000 || (last && Date.parse(last)>Date.parse(stamp))) return {...empty,latest:last};
 const flights = departureMap({date:day,nextDate:shiftKstDay(day,1),terminal:'T1',buildingScope:'all',window:{startMin:0,endMin:1440},rows:payload.flights}).flights;
 const late:GateRow[] = [];
 for(const f of flights){
   const m=minuteOfDay(day,f.scheduledAt);
   if(m===null || !['T1','T2','CONCOURSE'].includes(f.building))continue;
   const tm=String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
   late.push([f.building,/^\d{1,3}$/.test(f.gate||'')?Number(f.gate):0,tm,f.flightNumber,f.destination?.name||f.destinationCode||'확인 중',f.id,f.group]);
 }
 if(!late.length)return {...empty,latest:stamp};
 late.sort((a,b)=>a[2].localeCompare(b[2]));
 // A published timetable may contain a handful of planned gates. It is
 // usable for destination shares, never as evidence of actual gate coverage.
 if(payload.basis==='OFFICIAL_DEPARTURE_SCHEDULE'||!late.some(row=>row[1])){
   return {...empty,late,latest:stamp,ok:true,gatePending:true};
 }
 const sameKstDay=(at:string)=>Number.isFinite(Date.parse(at))&&new Date(Date.parse(at)+32400000).toISOString().slice(0,10)===day;
 if(!sameKstDay(stamp))return {...empty,latest:stamp};
 const next=Date.parse(stamp)>Date.parse(last);
 const before=sameDay?(next?saved.current:saved.before):null;
 const previous=before && sameKstDay(before.at) && Date.parse(before.at)<Date.parse(stamp)?new Date(before.at).toISOString():'';
 const early:GateRow[]=[];
 for(const row of late){
   const gate=before?.gates?.[gateKey(row)];
   if(previous&&row[3]&&Number.isInteger(gate)&&gate>0&&gate<=999&&row[1])early.push([row[0],gate,row[2],row[3],row[4],row[5],row[6]]);
 }
 const gates=Object.fromEntries(late.filter(row=>row[3]&&row[1]).map(row=>[gateKey(row),row[1]]));
 try {storage?.setItem(gateCache,JSON.stringify({schema:2,day,before:previous?before:null,current:{at:stamp,gates}}));} catch { /* storage disabled */ }
 return {early,late,previous:early.length?previous:'',latest:stamp,ok:true};
}
