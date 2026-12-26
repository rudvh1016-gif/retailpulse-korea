import {destinationOf} from './airport-destinations';
import {profileOf,type DayProfile} from './airport-day-profile';
import {isValidKstDay} from './kst';
import type {DailyObservation} from './holiday-period-comparison.mjs';
export const COMPARISON_COUNTRIES=['CN','JP','VN','US','TW','TH','HK','SG','AU','CA','PH','MY'] as const;
/** A stored complete scan is required. Unknown destinations/buildings could hide
 * flights for any country, so those days are excluded rather than understated. */
export function countryDayReader(profile:DayProfile){
 if(!isValidKstDay(profile.day))return ():DailyObservation[]=>[];
 const countries={T1:new Map<string,number>(),T2:new Map<string,number>()};
 let unknown=profile.unknownBuilding;
 let invalid=!Number.isSafeInteger(unknown)||unknown<0;
 for(const [building,scope] of [['T1',profile.T1],['T2',profile.T2],['CONCOURSE',profile.CONCOURSE]] as const){
  if(!scope||!Number.isSafeInteger(scope.total)||scope.total<0){invalid=true;continue;}
  const counts=countries[building==='CONCOURSE'?'T1':building];
  let counted=0;
  for(const [name,count] of Object.entries(scope.destinations??{})){
   if(!Number.isSafeInteger(count)||count<0){invalid=true;continue;}counted+=count;
   const country=destinationOf(name)?.country;if(!country)unknown+=count;else counts.set(country,(counts.get(country)??0)+count);
  }
  if(counted!==scope.total)invalid=true;
 }
 const complete=profile.complete===true&&!invalid&&unknown===0;
 // Resolve each destination once, then materialise only the scopes a reader needs.
 return (scope:'ALL'|'T1'|'T2'):DailyObservation[]=>COMPARISON_COUNTRIES.map(country=>{
  const count=scope==='ALL'?(countries.T1.get(country)??0)+(countries.T2.get(country)??0):countries[scope].get(country)??0;
  return {country,date:profile.day,value:complete?count:null,complete,metric:'departure_flights',scope};
 });
}
export function countryDayObservations(profile:DayProfile, selected:'ALL'|'T1'|'T2'='ALL'):DailyObservation[]{
 return countryDayReader(profile)(selected);
}
export function storedTerminalCountryDayObservations(rows:readonly {day:string;payload:string}[]){
 const result:{T1:DailyObservation[];T2:DailyObservation[]}={T1:[],T2:[]};
 for(const row of rows){try{const profile=profileOf(JSON.parse(row.payload));if(profile&&profile.day===row.day){const read=countryDayReader(profile);result.T1.push(...read('T1'));result.T2.push(...read('T2'));}}catch{/* Invalid records remain unavailable. */}}
 return result;
}
export function storedCountryDayObservations(rows:readonly {day:string;payload:string}[]):DailyObservation[]{
 return rows.flatMap(row=>{try{const profile=profileOf(JSON.parse(row.payload));return profile&&profile.day===row.day?countryDayObservations(profile):[];}catch{return [];}});
}
