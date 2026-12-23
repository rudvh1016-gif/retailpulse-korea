/** Reading prepared monthly totals must not import the collector’s airline registry. */
export const AIRPORT_MONTH_VERSION = 2;
export const MONTH_SCOPES = ['ALL', 'T1', 'T2', 'CONCOURSE', 'UNKNOWN'] as const;
export type MonthScope = typeof MONTH_SCOPES[number];
export interface MonthCounts {
 total:number; sides:Record<'EAST'|'WEST'|'CENTER'|'UNVERIFIED',number>;
 airlines:Record<string,number>; registrationCountries:Record<string,number>; destinationCountries:Record<string,number>;
 destinationSides?:Record<string,Record<'EAST'|'WEST'|'CENTER'|'UNVERIFIED',number>>;
}
export interface AirportFlightMonth {
 month:string; from:string; through:string|null; eligibleDays:number; includedDays:string[];
 excludedDays:Array<{day:string;reason:'NO_RAW'|'NO_COMPLETION_EVIDENCE'|'LIMIT'}>;
 cancelled:number; airlineNames:Record<string,string|null>; scopes:Record<MonthScope,MonthCounts>;
}
export interface AirportMonthlyRollups {
 version:number; asOf:string; preparedAt?:string; sidesVersion:string; destinationsVersion:string; months:AirportFlightMonth[];
 /** Preparation attempt marker; individual days still prove their own precision. */
 shiftProfileVersion?:number;
}
export function previousFlightMonth(month:string) {
 return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7))-2,1)).toISOString().slice(0,7);
}
export function nextFlightMonth(month:string) {
 return new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),1)).toISOString().slice(0,7);
}
/** A missing month/day is never a measured zero. */
export function monthlyMetric(current:AirportFlightMonth|undefined,previous:AirportFlightMonth|undefined,scope:MonthScope,key:(counts:MonthCounts)=>number){
 const value=(month:AirportFlightMonth|undefined)=>month?.includedDays.length?key(month.scopes[scope])/month.includedDays.length:null;
 const now=value(current),before=value(previous);
 return {current:now,previous:before,percent:now!==null&&before!==null&&before>0?(now/before-1)*100:null};
}
export function monthlyCategoryKeys(current:AirportFlightMonth|undefined,previous:AirportFlightMonth|undefined,scope:MonthScope,kind:'airlines'|'registrationCountries'|'destinationCountries') {
 return [...new Set([...Object.keys(current?.scopes[scope][kind]??{}),...Object.keys(previous?.scopes[scope][kind]??{})])]
  .sort((a,b)=>(current?.scopes[scope][kind][b]??0)-(current?.scopes[scope][kind][a]??0)||a.localeCompare(b));
}
