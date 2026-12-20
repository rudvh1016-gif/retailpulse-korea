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
  '교대 전 변경된 탑승구가 있는지 확인해 주세요.',
  '다음 조가 쓸 포장재와 쇼핑백을 미리 채워 주세요.',
  '진열대가 비어 있으면 창고 재고를 확인해 주세요.',
  '품절 상품은 대신 안내할 수 있는 색상과 사이즈를 확인해 주세요.',
  '계산 대기 줄이 길어지면 지원 가능한 직원을 불러 주세요.',
  '예약품 인도 전 상품과 수량을 예약 내역과 대조해 주세요.',
  '결제 전 행사 대상 상품과 할인 적용 금액을 확인해 주세요.',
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
    const formatted=lang==='ko'?`${year}년 ${Number(month)}월 ${Number(day)}일`:date;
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
  return {date:day.replaceAll('-', '/')+' · '+location,upcoming,basis,link};
}

// Only fields below can enter the short message, including the image and share sheet.
export function handoffDocument(day:string,terminal:Terminal,source:string|null,window:ShiftWindowResult|null,lang:ShareLang='ko'):ShareDocument {
  const {data,location,collected,checked}=handoffData(day,terminal,source,window);
  if (lang!=='ko') {
    const [title,action]={
      en:['Shift handoff','Check gate changes before handover.'],
      zh:['交班提醒','请在交班前确认登机口变更。'],
      ja:['引き継ぎ','交代前に搭乗口の変更をご確認ください。'],
    }[lang];
    return {title:'KORETAIL · '+title,lines:[
      {kind:'text',text:day+' · '+terminal},
      {kind:'text',text:action,paragraph:true},
      ...sourceLines(collected,checked,lang),briefingLink(lang),
    ]};
  }
  const title=day.replaceAll('-', '/')+' '+location+(data?' 출발 예정':' 근무 전달');
  const lines:ShareDocument['lines']=[];
  if(data){
    const side=data.side==='EAST'?'동편':'서편';
    for(const band of [data.current,data.next]){
      if(!band)continue;
      const area=data.side&&band.area!==null?' ('+side+'·중앙 '+band.area+'편)':'';
      lines.push({kind:'text',text:range(band)+'  '+band.total+'편'+area});
    }
  }
  lines.push({kind:'text',text:handoffTasks[0],paragraph:true},...sourceLines(collected,checked,lang));
  return {title,lines};
}
