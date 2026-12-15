export const normalizeHolidayName=(name:string)=>name.trim().replace(/^(?:성탄절|기독탄신일|성탄일|성탄 연휴|크리스마스(?: 연휴)?|Christmas(?: Day)?)(?:\s*·\s*다음 날)?$/iu,'크리스마스');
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
