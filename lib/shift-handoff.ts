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

// Report topics are independent of the short message's wording and line order.
export function shiftReportSections(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null) {
  const {data,location,collected,checked}=handoffData(day,terminal,source,window);
  const upcoming:ShareDocument['lines']=[];
  if(data){
    const {range,total,area}=windowLines(data);
    upcoming.push({kind:'text',text:range+' KST'},{kind:'item',text:'전체 출발 예정 '+total});
    if(area)upcoming.push({kind:'item',text:area});
  }
  const basis:ShareDocument['lines']=[{kind:'note',text:'인천국제공항공사 운항 자료 · '+(collected?'수집 '+collected+' KST':'수집 시각 미확인')}];
  if(checked)basis.push({kind:'note',text:'최종 확인 '+checked+' KST'});
  const link:ShareDocument['lines']=[
    {kind:'note',text:'받는 분의 설정으로 오늘 브리핑 열기'},
    {kind:'note',text:'https://koretaildata.com/ko?insight=briefing&via=team'},
  ];
  return {date:day+' · '+location,upcoming,basis,link};
}

// Only fields below can enter the short message, including the image and share sheet.
export function handoffDocument(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null,lang:'ko'|'en'|'zh'|'ja'='ko'):ShareDocument {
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
  const {data,location,collected,checked}=handoffData(day,terminal,source,window);
  const title=day+' '+location+(data?' 출발 예정':' 교대 인계');
  const lines:ShareDocument['lines']=[];
  if(data){
    const side=data.side==='EAST'?'동편':'서편';
    for(const band of [data.current,data.next]){
      if(!band)continue;
      const area=data.side&&band.area!==null?' ('+side+'·중앙 '+band.area+'편)':'';
      lines.push({kind:'text',text:range(band)+'  '+band.total+'편'+area});
    }
  }
  lines.push({kind:'text',text:handoffTasks[0]});
  const stamp=(time:string)=>time.startsWith(day+' ')?time.slice(-5):time;
  const basis=collected?'수집 '+stamp(collected):'수집 시각 미확인';
  lines.push({kind:'note',text:'인천국제공항공사 · '+basis+(checked?' · 확인 '+stamp(checked):'')+(collected||checked?' KST':'')});
  return {title,lines};
}
