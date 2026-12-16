import {expect,type Page} from '@playwright/test';
import summary from './airport-focus/summary.json' with {type:'json'};
import {AIRPORT_SIDES_VERSION} from '../../lib/airport-sides';


export const day='2026-11-01',now=`${day}T13:00:00+09:00`;
const shiftHours=Array.from({length:24},(_,hour)=>hour===7?1:hour===8?2:hour===10?1:0);
const historicalDay=(date:string,terminal:'T1'|'T2')=>({day:date,complete:true,sidesVersion:AIRPORT_SIDES_VERSION,total:terminal==='T2'?4:1,hours:terminal==='T2'?shiftHours:Array.from({length:24},(_,hour)=>hour===9?1:0),sides:terminal==='T2'?[2,1,1,0]:[1,0,0,0],groups:{}});
const history=Array.from({length:31},(_,index)=>{const date=`2026-10-${String(index+1).padStart(2,'0')}`;return {T1:historicalDay(date,'T1'),T2:historicalDay(date,'T2')};});
export function flightData(date:string){
 const retrievedAt=`${date}T06:00:00+09:00`;
 const row=(physicalFlightId:string,hour:string,gate:string,airportCode:string,terminal='T2')=>({physicalFlightId,flightNumber:physicalFlightId,scheduledAt:`${date}T${hour}:00+09:00`,retrievedAt,direction:'departure',terminal,gate,airportCode,status:'scheduled'});
 return {mode:'live-flights',serviceDateKst:date,generatedAt:now,retrievedAt,truncated:false,basis:'COLLECTED_FLIGHT_RECORDS',flights:[
  row('WEST-JP','07:00','225','NRT'),row('EAST-CN-1','08:00','268','PVG'),row('EAST-CN-2','08:30','270','PEK'),row('CENTRE-US','10:00','250','LAX'),
  row('AFTER-SHIFT','16:00','268','NRT'),row('OTHER-TERMINAL','09:00','26','NRT','T1'),
 ]};
}
export async function fixtures(page:Page){
 await page.clock.setFixedTime(new Date(now));await page.emulateMedia({reducedMotion:'reduce'});
 // Every response here is synthetic and limited to the selected date. No live
 // airport service or third-party data is needed to verify the navigation.
 await page.route('**/api/**',route=>route.fulfill({status:503,json:{status:'UNAVAILABLE'}}));
 await page.route('**/api/live/summary*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  return route.fulfill({json:{...summary,generatedAt:now,todayKst:day,serviceDateKst:date,dayRelation:date===day?'TODAY':date<day?'PAST':'FUTURE',airport:{...summary.airport,serviceDateKst:date}}});
 });
 await page.route('**/api/live/flights*',route=>route.fulfill({json:flightData(new URL(route.request().url()).searchParams.get('date')??day)}));
 await page.route('**/api/live/airport-days*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  return route.fulfill({json:{mode:'airport-days',date,history:history.filter(row=>row.T1.day<date),countryDays:[]}});
 });
 await page.route('**/api/live/glance-week-reference*',route=>{
  const date=new URL(route.request().url()).searchParams.get('date')??day;
  const previousDay=new Date(Date.parse(`${date}T00:00:00Z`)-7*86_400_000).toISOString().slice(0,10);
  return route.fulfill({json:{status:'READY',month:date.slice(0,7),data:{day:date,previousDay,passengers:{all:null,T1:null,T2:null},flights:null,selectedFlights:{all:6,T1:1,T2:5,CONCOURSE:0},...(date===day?{selectedFlightSnapshot:{day:date,retrievedAt:`${date}T06:00:00+09:00`,provisional:true}}:{})}}});
 });
}
export async function saveShift(page:Page){
 const settings=page.getByTestId('shift-settings');await expect(settings).toBeVisible();
 // The label-text matcher includes nested options; the accessible combobox
 // name remains the field label, as confirmed by the browser's ARIA snapshot.
 await settings.getByRole('combobox',{name:'터미널',exact:true}).selectOption('T2');
 await settings.getByRole('combobox',{name:'매장 위치 (선택)',exact:true}).selectOption('WEST');
 await settings.getByRole('combobox',{name:'업종',exact:true}).selectOption('fashion');
 await settings.getByRole('combobox',{name:'근무 시작',exact:true}).selectOption('07:00');
 await settings.getByRole('combobox',{name:'근무 종료',exact:true}).selectOption('15:00');
 await settings.getByRole('button',{name:'저장하고 보기',exact:true}).click();
 await expect(page.getByTestId('shift-briefing')).toHaveAttribute('data-configured','true');
 await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');
}

