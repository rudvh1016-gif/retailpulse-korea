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

export function windowLines(data:ShiftWindowResult) {
  const {current,next,side}=data;
  const range=(span:typeof current)=>kstMinute(span.startAt).slice(-5)+'–'+kstMinute(span.endAt).slice(-5);
  const count=(first:number,second:number|undefined)=>first+'편'+(second===undefined?'':' → '+second+'편');
  const area=side && current.area!==null && (!next||next.area!==null)
    ?(side==='EAST'?'동편':'서편')+'·중앙 포함 '+count(current.area,next?.area??undefined):null;
  return {range:range(current)+(next?' → '+range(next):''),total:count(current.total,next?.total),area};
}

export const handoffTasks = [
  '교대 전 변경된 탑승구를 확인해 주세요.',
  '교대 전 포장재와 쇼핑백 수량을 확인해 주세요.',
  '교대 전 진열대의 빈자리를 확인해 주세요.',
  '교대 전 품절 상품의 대체 상품을 확인해 주세요.',
] as const;

// Only fields below can enter the short message, including the image and share sheet.
export function handoffDocument(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null,lang:'ko'|'en'|'zh'|'ja'='ko',pure?:string|null):ShareDocument {
  if (lang!=='ko') {
    const [title,action]={
      en:['Shift handoff','Check gate changes before handover. Open today’s briefing with your settings.'],
      zh:['交班提醒','请在交班前确认登机口变更。使用自己的设置打开今日简报。'],
      ja:['引き継ぎ','交代前に搭乗口の変更をご確認ください。ご自身の設定で本日の案内を開きます。'],
    }[lang];
    return {title:'KORETAIL · '+title,lines:[
      {kind:'text',text:day+' · '+terminal},
      {kind:'note',text:'Incheon International Airport Corporation · '+(kstMinute(source)||'—')+' KST'},
      {kind:'text',text:action},
      {kind:'note',text:'https://koretaildata.com/'+lang+'?insight=briefing&via=team'},
    ]};
  }
  const data=window?.day===day&&window.terminal===terminal?window:null;
  const lines:ShareDocument['lines']=[{kind:'text',text:day+' · '+terminal+(terminal==='T1'?' (탑승동 포함)':'')}];
  if(data){
    const {range,total,area}=windowLines(data);
    lines.push({kind:'text',text:range+' KST'},{kind:'item',text:'전체 출발 예정 '+total});
    const local=pure===undefined?area:pure;
    if(local)lines.push({kind:'item',text:local});
  }
  const collected=kstMinute(data?.retrievedAt??source),checked=kstMinute(data?.checkedAt);
  lines.push({kind:'note',text:'인천국제공항공사 운항 자료 · '+(collected?'수집 '+collected+' KST':'수집 시각 미확인')});
  if(checked&&checked!==collected)lines.push({kind:'note',text:'최종 확인 '+checked+' KST'});
  lines.push({kind:'text',text:handoffTasks[0]},
    {kind:'note',text:'받는 분의 설정으로 오늘 브리핑 열기'},
    {kind:'note',text:'https://koretaildata.com/ko?insight=briefing&via=team'});
  return {title:'KORETAIL · 다음 조 전달',lines};
}

import {teamUrl} from './seller-kakao';
import {shiftKstDay} from './kst';
/** Compact text and image use the same lines. The SDK renders the last two as a link button. */
export function compactHandoff(original:ShareDocument,day:string,tomorrow:boolean,task:string,showArea:boolean){
 const rows=original.lines;
 const top=tomorrow?shiftKstDay(day,1)+' 내일 오픈 · '+rows[0].text.split(' · ')[1]:rows[0].text;
 const source=rows.find(x=>x.text.startsWith('인천국제공항공사'))?.text;
 const stamp=source?.replace(' 운항 자료','').replace(day+' ','');
 const facts=rows.slice(1).filter(x=>x.kind==='item'||x.text.endsWith(' KST')&&x.kind==='text');
 const message=[top+(!tomorrow&&stamp?' · '+stamp:''),!tomorrow?facts.filter(x=>showArea||x.kind!=='item'||x.text.startsWith('전체')).map(x=>x.text).join(' · '):'',task].filter(Boolean);
 const doc:ShareDocument={title:message[0],lines:[...message.slice(1),'내 근무시간으로 보기',teamUrl].map(text=>({kind:'text',text}))};
 return {doc,text:[doc.title,...doc.lines.map(x=>x.text)].join('\n'),kakao:message.join('\n')};
}
