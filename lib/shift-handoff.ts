import {displayDate} from './display-date';
import type {BusinessPreferences} from './business-preferences';
import type {ShareDocument} from './prep-share';
import type {ShiftWindowResult} from './shift-window';

type Terminal=BusinessPreferences['terminal'];
export function resolveShiftView(saved:BusinessPreferences, configured:boolean, selected:Terminal|'all', visiting:boolean) {
  const conflict=configured && selected!=='all' && selected!==saved.terminal;
  const temporary=conflict && visiting;
  const terminal=configured&&!temporary?saved.terminal:selected;
  // A selection in a different building has no authority over the saved side.
  const preferences:BusinessPreferences=configured&&!temporary?saved:{
    version:1,place:'airport',terminal:terminal==='all'?'T1':terminal,side:null,hours:configured?saved.hours:null,
  };
  return {terminal,preferences,conflict,temporary};
}

export function kstMinute(iso:string|null|undefined) {
  const at=Date.parse(iso??'');
  return Number.isFinite(at)?new Date(at+9*3_600_000).toISOString().slice(0,16).replace('T',' '):'';
}

function range(span:ShiftWindowResult['current']) {
  return kstMinute(span.startAt).slice(-5)+'–'+kstMinute(span.endAt).slice(-5);
}

export function windowLines(data:ShiftWindowResult) {
  const {current,next,side}=data;
  const count=(first:number,second:number|undefined)=>first+'편'+(second===undefined?'':' → '+second+'편');
  const area=side && current.area!==null && (!next||next.area!==null)
    ?(side==='EAST'?'동편':'서편')+'·중앙 포함 '+count(current.area,next?.area??undefined):null;
  return {range:range(current)+(next?' → '+range(next):''),total:count(current.total,next?.total),area};
}

export const handoffTasks = [
  '교대 전 탑승구 변경 여부 확인',
  '교대 전 포장재·쇼핑백 수량 확인',
  '교대 전 진열대 빈자리 확인',
  '교대 전 품절 상품의 대체품 확인',
] as const;

function handoffData(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null) {
  const data=window?.day===day&&window.terminal===terminal?window:null;
  const collected=kstMinute(data?.retrievedAt??source),checked=kstMinute(data?.checkedAt);
  const location=terminal+(terminal==='T1'?' (탑승동 포함)':'');
  return {data,location,collected,checked:checked===collected?'':checked};
}

type ShareLang='ko'|'en'|'zh'|'ja';
export function sourceLines(collected:string,checked:string,lang:ShareLang):ShareDocument['lines']{
  const [source,unknown,verified]={
    ko:['인천국제공항공사 운항자료 수집','수집 시각 미확인','최종 확인'],
    en:['Incheon International Airport Corporation · Flight data','Collection time unavailable','Last checked'],
    zh:['仁川国际机场公社航班数据采集','采集时间未知','最后确认'],
    ja:['仁川国際空港公社の運航データ取得','取得時刻不明','最終確認'],
  }[lang];
  const stamp=(value:string)=>{
    const [date,time]=value.split(' ');
    const [year,month,day]=date.split('-');
    const formatted=lang==='ko'?`${year}년 ${Number(month)}월 ${Number(day)}일`:displayDate(date);
    return {kind:'note' as const,text:formatted+' '+time+' KST',timestamp:true};
  };
  const rows:ShareDocument['lines']=[{kind:'note',text:source,paragraph:true},collected?stamp(collected):{kind:'note',text:unknown}];
  if(checked&&checked!==collected)rows.push({kind:'note',text:verified},stamp(checked));
  return rows;
}

export function briefingLink(lang:ShareLang):ShareDocument['lines'][number]{
  const text={ko:'오늘 브리핑 열기 · 받는 분 설정 기준',en:'Open today’s briefing with your settings',zh:'按自己的设置查看今日简报',ja:'自分の設定で本日の案内を開く'}[lang];
  return {kind:'note',text,url:'https://koretaildata.com/'+lang+'?insight=briefing&via=team',paragraph:true};
}

// Report topics are independent of the short message's wording and line order.
export function shiftReportSections(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null) {
  const {data,location,collected,checked}=handoffData(day,terminal,source,window);
  const upcoming:ShareDocument['lines']=[];
  if(data){
    const {range,total,area}=windowLines(data);
    upcoming.push({kind:'text',text:range+' KST'},{kind:'item',text:'전체 출발 예정 '+total});
    if(area)upcoming.push({kind:'item',text:area});
  }
  const basis=sourceLines(collected,checked,'ko');
  const link=[briefingLink('ko')];
  return {date:displayDate(day)+' · '+location,upcoming,basis,link};
}

export type QuickFacts={
  day:string; terminal:Terminal; source:string|null; window:ShiftWindowResult|null;
  today:boolean; destinations:ShareDocument['lines']; volume:string|null; peak:string|null;
};
export type QuickField='window'|'volume'|'peak'|'destinations'|'link';
export type QuickSelection={fields:QuickField[];tasks:number[];memo:string};

const actions={
  ko:handoffTasks,
  en:['Check gate changes','Check packaging and shopping bags','Check shelves for gaps','Check alternatives for sold-out items'],
  zh:['确认登机口变更','清点包装材料和购物袋','检查货架空位','确认缺货商品的替代品'],
  ja:['搭乗口の変更を確認','包装資材と手提げ袋の残数を確認','陳列棚の空きを確認','欠品時の代替商品を確認'],
};

export function teamNotes(selection:QuickSelection,lang:ShareLang):ShareDocument['lines']{
  const lines:ShareDocument['lines']=[];
  actions[lang].forEach((text,index)=>{
    if(selection.tasks.includes(index))lines.push({kind:'item',text,paragraph:!lines.length});
  });
  const memo=selection.memo.trim();
  if(memo){
    lines.push({kind:'heading',text:{ko:'특이사항',en:'Notes',zh:'注意事项',ja:'特記事項'}[lang]});
    for(const text of memo.split(/\r?\n/))if(text.trim())lines.push({kind:'text',text:text.trim()});
  }
  return lines;
}

// Only selected figures and explicit notes enter the quick message. Never pass shift settings here.
export function handoffDocument(facts:QuickFacts,selection:QuickSelection,lang:ShareLang):ShareDocument {
  const {day,terminal,window,source}=facts;
  const {data,location,collected,checked}=handoffData(day,terminal,source,window);
  const has=(field:QuickField)=>selection.fields.includes(field);
  const lines:ShareDocument['lines']=[];
  const unit={ko:'편',en:' flights',zh:'班',ja:'便'}[lang];
  if(has('window')&&data){
    const side=data.side==='EAST'?{ko:'동편',en:'East',zh:'东区',ja:'東側'}:{ko:'서편',en:'West',zh:'西区',ja:'西側'};
    const central={ko:'·중앙',en:' + Central',zh:'及中央区',ja:'・中央'}[lang];
    for(const band of [data.current,data.next]){
      if(!band)continue;
      const area=data.side&&band.area!==null?' ('+side[lang]+central+' '+band.area+unit+')':'';
      lines.push({kind:'text',text:range(band)+'  '+band.total+unit+area});
    }
  }
  if(has('volume')&&facts.volume)lines.push({kind:'text',text:facts.volume});
  if(has('peak')&&facts.peak)lines.push({kind:'text',text:facts.peak});
  if(has('destinations'))lines.push(...facts.destinations);
  const figures=lines.length>0;
  const title=displayDate(day)+' '+(lang==='ko'?location:terminal)+' '+(figures?
    {ko:'출발 예정',en:'Departures',zh:'计划出发',ja:'出発予定'}:
    {ko:'교대 인계',en:'Shift handoff',zh:'交班提醒',ja:'引き継ぎ'})[lang];
  lines.push(...teamNotes(selection,lang));
  if(figures)lines.push(...sourceLines(collected,checked,lang));
  if(has('link'))lines.push(briefingLink(lang));
  return {title,lines};
}
