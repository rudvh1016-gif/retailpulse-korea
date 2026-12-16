import {normalizeHolidayName} from './holiday-name.mjs';
export {normalizeHolidayName};

/** Shorten known long scope notes without losing half-day or eligibility limits. */
export function holidayScope(scope:string) {
 if(scope.startsWith('결의 28/2026/QH16 제2조에 따른 근로자 유급휴일.'))return '근로자 유급휴일';
 if(scope.startsWith('공화국 기념일. 전날 10월 28일 오후 1시부터'))return '10/28 오후 1시부터 휴일';
 if(scope.startsWith('내무부 관보의 전국 공휴일; 정부 사무소·공공기관'))return '공공기관 휴무 · 민간은 미확인';
 if(scope.startsWith('전국 법정 공휴일 1일. 2027년 연결 연휴'))return '법정 공휴일 · 연휴와 대체근무 미확인';
 if(scope.startsWith('정부 행정기관 일정. 1월 2~3일은 주말'))return '정부 행정기관 휴무';
 return scope;
}
type Holiday = {id:string;country?:string;countryLabel:string;name:string;start:string;end:string;kind?:string;type?:string};

/** Preserve regional scopes and source links internally, but show one country per date range. */
export function groupHolidayDates<T extends Holiday>(events:readonly T[], korean=true) {
  const groups=new Map<string,{title:string;events:T[]}>();
  for (const event of events) {
    const name=korean&&event.name.startsWith(event.countryLabel+' ')?event.name.slice(event.countryLabel.length+1):event.name;
    const title=korean?normalizeHolidayName(name):name;
    const key=korean?JSON.stringify([event.kind??event.type,event.start,event.end,title]):event.id;
    const group=groups.get(key);
    if(group) group.events.push(event);
    else groups.set(key,{title,events:[event]});
  }
  return [...groups.values()];
}

/** Calendar days keep their exact ranges. Upcoming cards group the same Christmas
 * across countries, with the local dates retained in each section. */
export function holidayCards<T extends Holiday>(events:readonly T[], korean=true) {
 const cards=new Map<string, {title:string;events:T[];ranges:{title:string;events:T[]}[]}>();
 for(const range of groupHolidayDates(events,korean)){
  const first=range.events[0];
  const christmas=first.start.slice(0,4)+'-12-25';
  const shared=korean&&range.title==='크리스마스'&&first.start<=christmas&&first.end>=christmas;
  const key=shared?'christmas:'+christmas+':'+(first.kind??first.type):first.id;
  const card=cards.get(key);
  if(card){
   card.events.push(...range.events);
   card.ranges.push(range);
  }else cards.set(key,{title:range.title,events:[...range.events],ranges:[range]});
 }
 return [...cards.values()].map(card=>{
  const dates=card.events.flatMap(event=>[event.start,event.end]).sort();
  const compact=(iso:string)=>iso.slice(5).split('-').map(Number).join('/');
  // The same country's local calendars (e.g. Hawaii and Guam) remain
  // visible in the breakdown without inflating the country count.
  const countryCount=new Set(card.events.map(event=>event.country||event.countryLabel)).size;
  return {...card,countryCount,span:compact(dates[0])+(dates.at(-1)===dates[0]?'':'~'+compact(dates.at(-1)!))};
 });
}
