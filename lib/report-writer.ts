import type {BusinessPreferences} from './business-preferences';
import type {IndustryId} from './industry-ids';
import type {ShareDocument} from './prep-share';

export type Audience='team'|'office';
export const topics={
  upcoming:'다음 두 구간 출발편', volume:'선택한 근무의 전체 편수', peak:'출발편 최다 시간',
  destinations:'주요 목적지', comparison:'지난주·지난달 비교', actions:'업종별 준비사항',
  hours:'근무시간·업종 공개', link:'오늘 브리핑 링크',
} as const;
export type Topic=keyof typeof topics;
type Lines=ShareDocument['lines'];
export type ReportFacts={scope:string;date:string; basis:Lines; warning:Lines; groups:Record<Topic,Lines>};
export type Entry={situation:string;action:string;request:string};
export type Template={title:string;fixed:string;topics:Topic[]};
export type Draft=Template&{entry:Entry;legacy?:Entry;saved:boolean;message:string;original:string|null};
export const titles={team:'다음 조 인계',office:'공항 매장 근무 보고'};
export const phrases={
  team:['교대 전 변경된 탑승구를 확인해 주세요.','진열대 빈자리를 확인해 주세요.','포장재와 쇼핑백 수량을 확인해 주세요.','품절 품목의 대체 상품을 안내해 주세요.'],
  office:['다음 피크 전 응대 인원 조정을 검토해 주세요.','추가 입고 가능 일정 확인을 요청드립니다.','행사 안내물의 최신 기준을 공유해 주세요.','현장 문의에 대한 응대 기준 확인을 부탁드립니다.']
};
export const entryLabels=(kind:Audience)=>({situation:'현장 상황',action:'완료한 조치',request:kind==='team'?'다음 조 확인 사항':'본사 요청 사항'});
export function newDraft(kind:Audience):Draft {
  return {title:titles[kind],fixed:'',topics:kind==='office'?['volume','peak','destinations','comparison']:['upcoming','link'],
    entry:{situation:'',action:'',request:''},saved:false,message:'',original:null};
}
export const reportKey=(kind:Audience)=>'koretail-report-v1-'+kind;
const trim=(text:unknown,limit:number)=>typeof text==='string'?text.slice(0,limit):'';
const unavailable='기기에 저장하지 못했습니다. 지금 작성한 내용은 이 화면에서만 유지됩니다.';

// Keep templates common. The original date/terminal/side key cannot tell
// two shifts apart, so its entries are available only on explicit import.
export function reportScope(day:string,preferences:Pick<BusinessPreferences,'terminal'|'side'|'hours'>,industry:IndustryId|null,staff?:string) {
  const {terminal,side,hours}=preferences;
  return [day,terminal,side??'all',hours?hours.open+'-'+hours.close:'day',industry??'none',staff??'web'].join('/');
}
function readEntry(record?:Partial<Entry>):Entry {
  return {situation:trim(record?.situation,360),action:trim(record?.action,360),request:trim(record?.request,360)};
}
export function loadDraft(kind:Audience,scope:string):Draft {
  const initial=newDraft(kind);
  try{
    const original=localStorage.getItem(reportKey(kind));
    if(!original)return initial;
    const value=JSON.parse(original);
    if(value?.version!==1||!Array.isArray(value.topics)||!value.entries||typeof value.entries!=='object'||Array.isArray(value.entries))throw new Error();
    const entry=readEntry(value.entries[scope]);
    const oldKey=scope.split('/').slice(0,3).join('/');
    const legacy=scope!==oldKey?readEntry(value.entries[oldKey]):undefined;
    const topicsChosen=(Object.keys(topics) as Topic[]).filter(key=>value.topics.includes(key));
    return {original,title:trim(value.title,48),fixed:trim(value.fixed,240),topics:topicsChosen,saved:true,
      entry,legacy:legacy&&Object.values(legacy).some(v=>v.trim())?legacy:undefined,
      message:'저장한 양식을 열었습니다. 변경하면 이 기기에 자동 저장됩니다.'};
  }catch{return {...initial,message:'저장 내용을 읽지 못했습니다. 현재 화면에서만 작성할 수 있습니다.'};}
}

export function persistDraft(kind:Audience,scope:string,draft:Draft):Draft {
  try{
    const key=reportKey(kind);
    const prior=localStorage.getItem(key);
    if(prior!==draft.original)return {...draft,saved:false,message:'다른 창에서 저장 내용이 바뀌었습니다. 현재 문구를 복사한 뒤 다시 열어 주세요.'};
    const entries=prior?JSON.parse(prior).entries:{};
    if(Object.values(draft.entry).some(v=>v.trim()))entries[scope]=draft.entry;
    else delete entries[scope];
    // Persist the writer's input only, never a frozen set of airport figures.
    const original=JSON.stringify({version:1,title:draft.title,fixed:draft.fixed,topics:draft.topics,entries});
    localStorage.setItem(key,original);
    return {...draft,original,saved:true,message:'이 기기에 저장했습니다. 변경하면 자동 저장됩니다.'};
  }catch{return {...draft,saved:false,message:unavailable};}
}
export function clearDraft(kind:Audience,draft:Draft):Draft {
  try{
    const key=reportKey(kind);
    if(localStorage.getItem(key)!==draft.original)return {...draft,saved:false,message:'저장 내용이 변경됐습니다. 다시 열어 확인해 주세요.'};
    localStorage.removeItem(key);
    return {...newDraft(kind),message:'이 양식과 날짜별 기록을 삭제했습니다.'};
  }catch{return {...draft,message:'기기에서 삭제할 수 없습니다. 브라우저 저장 권한을 확인해 주세요.'};}
}

export function buildReport(kind:Audience,draft:Draft,facts:ReportFacts):ShareDocument {
  const lines:Lines=[{kind:'text',text:facts.date}];
  const include=(key:Topic)=>draft.topics.includes(key);
  const add=(value:string)=>{
    for(const text of value.trim().split(/\r?\n/)) if(text.trim())lines.push({kind:'text',text:text.trim()});
  };
  add(draft.fixed);
  const shiftData=include('volume')||include('peak')||include('destinations')||include('comparison');
  const missing:string[]=[];
  for(const key of Object.keys(topics) as Topic[]){
    if(key==='link'||!include(key))continue;
    const rows=facts.groups[key];
    if(rows.length)lines.push(...rows);
    else missing.push(topics[key]);
  }
  if(missing.length)lines.push({kind:'note',text:'자료 없음 · '+missing.join(' / ')});
  if(shiftData)lines.push(...facts.warning);
  const labels=entryLabels(kind);
  for(const key of Object.keys(labels) as (keyof Entry)[]){
    if(!draft.entry[key].trim())continue;
    lines.push({kind:'heading',text:labels[key]});
    add(draft.entry[key]);
  }
  if(shiftData||include('upcoming'))lines.push(...facts.basis);
  if(include('link'))lines.push(...facts.groups.link);
  return {title:draft.title.trim()||titles[kind],lines};
}
