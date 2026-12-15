export const normalizeHolidayName=(name:string)=>name.trim().replace(/^(?:성탄절|기독탄신일|성탄일|성탄 연휴|크리스마스(?: 연휴)?|Christmas(?: Day)?)(?:\s*·\s*다음 날)?$/iu,'크리스마스');

/** Shorten known long scope notes without losing half-day or eligibility limits. */
export function holidayScope(scope:string) {
 if(scope.startsWith('결의 28/2026/QH16 제2조에 따른 근로자 유급휴일.'))return '근로자 유급휴일';
 if(scope.startsWith('공화국 기념일. 전날 10월 28일 오후 1시부터'))return '10/28 오후 1시부터 휴일';
 if(scope.startsWith('내무부 관보의 전국 공휴일; 정부 사무소·공공기관'))return '공공기관 휴무 · 민간은 미확인';
 if(scope.startsWith('전국 법정 공휴일 1일. 2027년 연결 연휴'))return '법정 공휴일 · 연휴와 대체근무 미확인';
 if(scope.startsWith('정부 행정기관 일정. 1월 2~3일은 주말'))return '정부 행정기관 휴무';
 return scope;
}
type Holiday = {id:string;countryLabel:string;name:string;start:string;end:string;kind?:string;type?:string};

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
