import {koretailChart} from './chart.mjs';
const PT=[{"name": "뷰티 제품", "label": "뷰티", "q": ["어떤 사용감을 원하세요?", "What kind of texture do you prefer?", "どんな使い心地がお好みですか？", "您喜欢哪种肤感？"], "choices": [["가볍고 산뜻한 느낌", "Light and fresh", "軽くてさっぱり", "轻薄清爽"], ["풍부하고 촉촉한 느낌", "Rich and creamy", "コクがあってしっとり", "绵密滋润"], ["직접 비교해 보고 싶어요", "I’d like to try both", "両方試してみたいです", "我想两种都试试"]], "tips": ["젤이나 묽은 로션처럼 가벼운 제형의 테스트 제품을 보여 주세요.", "크림처럼 도톰하게 발리는 제형을 보여 드리고, 바른 뒤의 느낌도 물어보세요.", "매장 위생 기준에 맞춰 두 제형을 따로 덜어 드리고, 어느 쪽이 편한지 물어보세요."]}, {"name": "상품 비교", "label": "럭셔리", "q": ["어떤 기준으로 비교해 드릴까요?", "What would you like to compare?", "どの点を比較しますか？", "您想比较哪些方面？"], "choices": [["소재", "Materials", "素材", "材质"], ["크기", "Size", "サイズ", "尺寸"], ["가격", "Price", "価格", "价格"]], "tips": ["두 제품의 소재 표기를 나란히 보여 주세요.", "실물과 제품 규격을 함께 보여 주세요.", "같은 통화로 최종 결제 금액을 비교해 주세요."]}, {"name": "카페 주문", "label": "카페", "q": ["매장에서 드시겠어요, 포장해 드릴까요?", "For here or to go?", "店内でお召し上がりですか？ お持ち帰りですか？", "请问您在店里用餐还是打包带走？"], "choices": [["여기서 먹을게요", "For here", "店内で", "堂食"], ["포장해 주세요", "To go", "持ち帰りで", "打包带走"]], "tips": ["매장 이용으로 주문을 받고, 음료를 받는 곳과 식기 반납 위치를 알려 주세요.", "포장 주문으로 표시하고, 여러 잔이면 컵 홀더가 필요한지 물어보세요."]}, {"name": "주류 구매", "label": "주류", "q": ["어떤 종류를 찾으세요?", "What are you looking for?", "何をお探しですか？", "您想选哪种酒？"], "choices": [["위스키", "Whisky", "ウイスキー", "威士忌"], ["와인", "Wine", "ワイン", "葡萄酒"], ["기타", "Something else", "その他", "其他"]], "tips": ["선호하는 향과 예산을 확인해 주세요.", "원하는 당도와 용량을 확인해 주세요.", "상품명을 함께 확인하고 재고를 살펴보세요."]}];
function handle(event){
 if(event.source!==parent||event.origin!==window.origin||!event.data?.entry)return;
 window.removeEventListener('message',handle);
 const {day,schedule,gateNumbers,presets,days,entry,krw,verifiedAt,index,mode}=event.data;
 const dateLabel=day.slice(5).replace('-','/');
 const currentDay=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
 const stamp=iso=>iso?new Date(Date.parse(iso)+32400000).toISOString().slice(5,16).replace('T',' ').replace('-','/'):'확인 중';
 const checked=stamp(verifiedAt);
 const collected=schedule.latest?stamp(schedule.latest):'확인 중';
 const compare=schedule.previous?stamp(schedule.previous).slice(-5)+' → '+collected.slice(-5)+' 수집':schedule.latest?collected+' 수집':'확인 중';
 const dataReady=()=>schedule.ok&&currentDay()===day;
 const gateReady=()=>dataReady()&&!schedule.gatePending&&storeResult().hasEvidence;
 const canCompare=()=>gateReady()&&!!schedule.previous&&storeResult().comparable;
 const waiting=()=>dataReady()?'탑승구 확인 중':'출발편 확인 중';
 const today={flights:schedule.late};
 function reload(){parent.postMessage('reload-commute',window.origin)}
 const checkDay=()=>{if(currentDay()!==day)reload()};
 document.addEventListener('visibilitychange',checkDay);
 setTimeout(checkDay,Date.parse(day+'T00:00:00+09:00')+86400000-Date.now()+100);
const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)], D=$('#dialog'), main=$('#main'), e=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const icons={
shop:'M3 10v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V10M2 8l2-5h16l2 5v1a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0ZM9 21v-6h6v6',
plane:'m21 14-7-5V4a2 2 0 0 0-4 0v5l-7 5v2l7-2v4l-3 2v1l5-1 5 1v-1l-3-2v-4l7 2z',
compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2.5 5.5L8 16l2.5-5.5z',
global:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2C6 7 6 17 12 22c6-5 6-15 0-20',
dots:'M5 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0M21 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
next:'m9 5 7 7-7 7',down:'m5 9 7 7 7-7',back:'m15 5-7 7 7 7',arrow:'M4 12h16m-6-6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',check:'m4 12 5 5L20 6',
clock:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
busy:'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 4a4 4 0 0 1 0 7m1 3a6 6 0 0 1 5 6v1',
chat:'M9 15H7l-4 3v-4a3 3 0 0 1-1-2V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v1m-5 3h6a3 3 0 0 1 3 3v8l-4-2h-5a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3Z',
note:'M6 3H4v18h16V3h-2M8 2h8v4H8zM8 11h8m-8 5h6',
handoff:'M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5',
pin:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
book:'M12 6C9 3 6 3 2 4v15c4-1 7-1 10 2 3-3 6-3 10-2V4c-4-1-7-1-10 2v15',
edit:'M5 15 17 3a2.8 2.8 0 0 1 4 4L9 19l-6 2zM14 6l4 4',
copy:'M8 8h13v13H8zM4 16H3V3h13v1',external:'M5 19 19 5M6 5h13v13',
info:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5',
phone:'M4 3l4-1 3 6-3 3 5 5 3-3 6 3-1 4c-1 4-9 0-13-4S0 4 4 3z',
search:'M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0M16 16l6 6',
route:'M6 3a3 3 0 1 1 0 6 3 3 0 1 1 0-6zm12 12a3 3 0 1 1 0 6 3 3 0 1 1 0-6zM9 6h7a3 3 0 1 1 0 6H8a3 3 0 1 0 0 6h7',
spark:'M10 3c0 6-2 8-8 9 6 1 8 3 8 9 1-6 3-8 9-9-6-1-8-3-9-9ZM19 2v6m-3-3h6',
settings:'M3 6h4m4 0h10M3 18h10m4 0h4M3 12h12m4 0h2M11 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m8 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m-2 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
stop:'M6 6h12v12H6Z',plus:'M12 4v16M4 12h16'};
function ic(n,s=20){return `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[n]}"/></svg>`}
const go=(a,b,cl='',extra='')=>`<button type="button" data-act="${a}" class="${cl}" ${extra}>${b}</button>`;
const arrow=ic('next',16), row=(a,ico,title,sub='',mark='',cl='')=>go(a,`<span class="tile ${cl}">${ic(ico,21)}</span><span class="txt"><b>${title}</b>${sub?`<small>${sub}</small>`:''}</span>${mark?`<span class="token">${mark}</span>`:''}${arrow}`,'row');
const primary=(a,t,i='')=>go(a,(i?ic(i):'')+t,'primary'), link=(t,u)=>`<a target="_blank" rel="noopener noreferrer" class="out" href="${u}">${t}${ic('external',16)}</a>`;
const names={store:'우리 매장',day:'공항 첫 출근',overview:'홈',airport:'터미널',country:'국가·노선',brief:'달러 계산기'};
const getRoute=()=>Object.hasOwn(names,location.hash.slice(1))?location.hash.slice(1):entry;
let page=getRoute(), state={area:0,start:750,end:1290,checks:[],quiz:[],memory:{},tour:0,slow:false}, prior=document.body,topic=0,lang=2,draft={},draftNote='',which='handoff';
let storage=true;try{Object.assign(state,JSON.parse(localStorage.getItem('koretail-commute-v1')||'{}'))}catch{storage=false}
function save(){try{localStorage.setItem('koretail-commute-v1',JSON.stringify(state))}catch{storage=false}}
if(!state.memory||typeof state.memory!=='object')state.memory={};
for(const [key,m] of Object.entries(state.memory)){
 if(!m||!Array.isArray(m.list)){delete state.memory[key];continue}
 m.list=m.list.filter(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[0]>0&&r[1]>=r[0]&&r[1]<=Date.now()).slice(0,100);
 if(!Number.isFinite(m.on)||m.on<0||m.on>Date.now())m.on=0;
}
if(![0,1,2].includes(state.side))state.side=0;
for(const k of ['checks','quiz'])if(!Array.isArray(state[k]))state[k]=[];
let tmo;
function toast(s){const t=$('#toasts');if(D.open){D.append(t);t.style.bottom='20px'}else{document.body.append(t);t.style.bottom=''}clearTimeout(tmo);t.textContent=s;t.classList.add('show');tmo=setTimeout(()=>t.classList.remove('show'),2450)}
const fmt=n=>String(n).padStart(2,'0'),time=ms=>new Date(ms).toLocaleTimeString('ko-KR',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),span=(s=state)=>hm(s.start)+'–'+hm(s.end);
const section=(t,body,action='')=>`<section><div class="sectitle"><h2>${t}</h2>${action}</div><div class="list">${body}</div></section>`;

function exitPage(){parent.postMessage('return-home',window.origin)}
function goto(to){closeSheet();if(to==='overview'){exitPage();return}page=to;render(true);window.scrollTo(0,0);main.focus({preventScroll:true})}
document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&!D.open){ev.preventDefault();exitPage()}})
function render(fresh=false){
 if(page!=='store')clearInterval(timerJob);
 if(activeChart6){activeChart6.destroy();activeChart6=null}
 document.documentElement.classList.toggle('light',state.tone==='light');document.documentElement.classList.toggle('dark',state.tone==='dark');document.body.dataset.page=page;document.documentElement.classList.toggle('reduce',state.slow);document.title=names[page]+' · KORETAIL';
 $('#hdr').innerHTML=`<div class="bar vbar">${go('goto:overview',ic('back',20)+'홈','gohome')}<strong>${names[page]}</strong><div>${go('settings',ic('settings',19),'icon','aria-label="출근 치트키 설정"')}${go('goto:overview',ic('close',21),'icon','aria-label="홈으로 닫기"')}</div></div>`;
 main.innerHTML=`<div class="scene ${fresh?'fresh':''}">${page==='store'?storePage():page==='day'?dayPage():otherPage()}<footer>${go('source',ic('info',15)+'자료 출처','textbtn')}<span>${storage?'이 브라우저에만 저장':'현재 화면에서만 유지'}</span></footer></div>`;
 drawCurrency();tick();if(page==='store')bindSwipe();
}
function sheet(title,content,back='',label=''){
 if(!D.open){prior=document.activeElement;D.showModal();document.body.classList.add('modal')}
 D.dataset.sheet=label;
 if(D.querySelector("#toasts"))document.body.append($("#toasts"));
 D.innerHTML=`<div class="sheethead">${back?go(back,ic('back'),'icon','aria-label="이전 화면"'):'<span class="icon"></span>'}<h2 id="sheetTitle">${title}</h2>${go('close',ic('close'),'icon x','aria-label="닫기"')}</div><div class="sheetbody">${content}</div>`;
 D.scrollTop=0;D.querySelector('.x').focus({preventScroll:true});
}
function closeNow(){if(D.open){if(D.querySelector('#toasts')){document.body.append($('#toasts'));$('#toasts').classList.remove('show')}D.close();document.body.classList.remove('modal');if(prior&&prior.isConnected)prior.focus({preventScroll:true})}}
D.addEventListener('cancel',ev=>{ev.preventDefault();closeSheet(true)});
D.addEventListener('click',ev=>{if(ev.target===D){const r=D.getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)closeSheet(true)}});
async function copyText(str){try{await navigator.clipboard.writeText(str);toast('복사했어요')}catch{let a=document.createElement('textarea');(D.open?D:document.body).append(a);a.value=str;a.select();let ok=false;try{ok=document.execCommand('copy')}catch{}if(ok){a.remove();toast('복사했어요')}else{a.className='copyFallback';toast('선택한 내용을 복사해 주세요')}}}
document.addEventListener('click',event=>{
 const btn=event.target.closest('[data-act]');if(!btn)return;const [a,v,w]=btn.dataset.act.split(':');
 if(a==='goto')goto(v);else if(a==='close')closeSheet(true);else if(a==='settings'||a==='source')info(a);
 else if(a==='tone'){state.tone=state.tone==='dark'?'light':state.tone==='light'?'auto':'dark';save();render();info('settings')}
 else if(a==='motion'){state.slow=!state.slow;save();document.documentElement.classList.toggle('reduce',state.slow);info('settings')}
 else if(a==='reload')reload();else if(a==='reset'){sheet('기기 기록 지우기',`<p>이 브라우저에 저장한 근무 설정과 기록, 첫 출근 체크와 연습 내역을 지울까요?</p>${primary('resetOK','이 기기 기록 지우기')}${go('close','취소','wide textbtn')}`,'settings')}
 else if(a==='resetOK'){try{localStorage.removeItem('koretail-commute-v1')}catch{}reload()}
 else if(!moneyAction(a,v)&&!v3action(a,v,w,btn)&&!storeAction(a,v,w,btn)&&!dayAction(a,v,w,btn))otherAction(a,v,w);
});
function info(a){if(a==='settings'){sheet('출근 치트키 설정',`<div class="list">${page==='store'?row('pick','pin','내 근무 구역',areaName(true)+' · '+span()):''}${row('tone','compass','화면 모드', '기기 설정 · 라이트 · 다크',({auto:'기기',light:'라이트',dark:'다크'})[state.tone||'auto'])}${row('motion','spark','화면 움직임 줄이기','기기의 모션 줄이기도 적용돼요',state.slow?'켬':'끔')}${row('source','info','사용한 자료와 범위')}${row('reset','handoff','기기 기록 지우기','이 브라우저에 저장한 출근 치트키 정보만 삭제')}</div>`);return}
sheet('자료 출처',`<h3>인천공항 출발 예정편</h3><p>오늘 이 기기에서 확인한 두 수집 시점의 배정을 비교해요. 변경 시각이나 실제 매장 방문 수를 뜻하지 않아요. 시각은 모두 한국 기준이에요.</p><p>인터넷면세점의 달러당 원화 표시값과 실제 매장 결제 금액은 다를 수 있어요.</p><p>설정과 대기 기록은 이 브라우저에만 저장합니다. 메모에는 개인 정보와 사내 기밀을 적지 마세요.</p>${link('공개 운항편','/api/live/flights?date='+day)}${link('7일 면세환율','/api/live/duty-free-exchange/recent')}${link('인천공항 입주자 가이드',guide+18)}`)}
const flightKey=r=>r[3]+'|'+r[2]+'|'+r[4],priorGates=new Map(schedule.early.map(r=>[flightKey(r),Number(r[1])||0]));
// Numeric keys were used by the six old presets and their queue logs.
const legacyAreas=['T2:208,209,210,211','T2:249,250,251,252,253','T2:220,221,222,223','T1:14,15,16,17,18','T1:8,9,10,11,12','CONCOURSE:105,106,107,108,109,110'];
const buildings={T1:'T1',T2:'T2',CONCOURSE:'탑승동'};
function readArea(key){
 const [building,raw='']=String(key).split(':');
 if(!Object.hasOwn(buildings,building))return null;
 const chosen=new Set(raw.split(',').map(Number));
 const gates=gateNumbers[building].filter(n=>chosen.has(n));
 return gates.length?{building,gates}:null;
}
const areaKey=({building,gates})=>building+':'+gates.join(',');
function describeGates(gates){
 const runs=[];
 for(let i=0;i<gates.length;i++){
  const first=gates[i];
  while(gates[i+1]===gates[i]+1)i++;
  runs.push(first===gates[i]?first:first+'~'+gates[i]);
 }
 return runs.join(', ')+'번';
}
function areaName(short=false){
 const {building,gates}=selection,name=buildings[building];
 const label=describeGates(gates);
 if(gates.length===gateNumbers[building].length)return name+' 전체';
 return name+' '+(short&&label.length>10?gates[0]+'번 외 '+(gates.length-1)+'개':label);
}
const minute=s=>{const [h,m]=s.split(':').map(Number);return 60*h+m};
const shifts=presets.map(([name,a,b])=>({name,start:minute(a),end:minute(b)}));
const hm=n=>fmt(Math.floor(n/60))+':'+fmt(n%60);
const shiftId=s=>shifts.findIndex(p=>p.start===s.start&&p.end===s.end);
const shiftName=s=>shifts[shiftId(s)]?.name||'직접 지정';
const validShift=s=>Number.isInteger(s.start)&&Number.isInteger(s.end)&&s.start>=0&&s.start<s.end&&s.end<=1440&&s.start%30===0&&s.end%30===0;
let selection=readArea(Number.isInteger(state.area)?legacyAreas[state.area]:state.area)??readArea(legacyAreas[0]);
state.area=areaKey(selection);
if(!validShift(state)){state.start=shifts[2].start;state.end=shifts[2].end}
function slots(s,action){
 return `<div role="group" class="segments shift7" aria-label="근무 시간대" style="--at:${shiftId(s)};--n:3" data-manual="${shiftId(s)===-1}">${shifts.map((p,j)=>go(action+':'+j,p.name,'',`aria-pressed="${shiftId(s)===j}" aria-label="${p.name} ${span(p)}"`)).join('')}</div>`
}
function syncSlots(s,el){
 const i=shiftId(s);el.style.setProperty('--at',i);el.dataset.manual=String(i===-1);el.querySelectorAll('button').forEach((b,j)=>b.setAttribute('aria-pressed',String(j===i)));
}
const minuteOfFlight=new Map([...schedule.early,...schedule.late].map(v=>[v,minute(v[2])]));
function inShift(v){const m=minuteOfFlight.get(v)??minute(v[2]);return m>=state.start&&m<state.end}
let storeCache=null;
function storeResult(){
 const key=[state.area,state.start,state.end].join('-');if(storeCache?.key===key)return storeCache;
 const chosen=new Set(selection.gates),near=n=>chosen.has(n),all=v=>v[0]===selection.building&&inShift(v);
 const early=schedule.early.filter(v=>all(v)&&near(v[1])),later=schedule.late.filter(all),late=later.filter(v=>near(v[1]));
 const delta=later.filter(v=>priorGates.has(flightKey(v))&&v[1]!==prevGate(v)&&(near(v[1])||near(prevGate(v))));
 const unassigned=later.some(v=>!v[1]);
 const hasEvidence=late.length>0||delta.length>0||(later.length>0&&!unassigned);
 const comparable=later.some(v=>priorGates.has(flightKey(v))&&(near(v[1])||near(prevGate(v))));
 return storeCache={key,early,late,delta,hasEvidence,comparable,unassigned}
}
const atStore=n=>n===12?storeResult().early:storeResult().late;
function changed(){return storeResult().delta}
function updateStore(i){
 const p=shifts[i];if(!p||shiftId(state)===i)return;
 state.start=p.start;state.end=p.end;save();
 syncSlots(state,$('.storeCore .shift7'));$('.setArea span').textContent=span();
 $('#shiftReview').innerHTML=storeSummary();
 glideIn($('.storeTitle'),[{opacity:.5,transform:'translateY(3px)'},{opacity:1,transform:'none'}],190)
}
function syncGateChoice(){
 const {building,gates}=draft;
 const all=gates.length===gateNumbers[building].length;
 const label=!gates.length?'탑승구를 골라 주세요':all?'전체 선택':describeGates(gates);
 $('#gateSelection').textContent=label.length>19?gates.length+'개 선택':label;
 $('#gateToggle').textContent=gates.length?'선택 해제':'전체 선택';
 $('[data-act="savePick"]').disabled=!gates.length;
 for(const b of $$('#gateGrid button'))b.setAttribute('aria-pressed',String(gates.includes(Number(b.value))));
}
window.addEventListener('resize',()=>{if(D.open&&$('#gateGrid'))syncGateJump()});
function syncGateJump(){
 const grid=$('#gateGrid'),jump=$('#gateJump');
 const remaining=grid.scrollHeight-grid.clientHeight;
 jump.hidden=remaining<=1;
 const atEnd=grid.scrollTop>=remaining-2;
 const list=gateNumbers[draft.building];
 const label=atEnd?list[0]+'번으로 ↑':list.at(-1)+'번으로 ↓';
 if(jump.textContent===label)return;
 jump.textContent=label;
 jump.value=atEnd?'first':'last';
}
function showGateGrid(){
 const {building,gates}=draft;
 for(const tab of $$('.gateBuildings button'))tab.setAttribute('aria-pressed',String(tab.value===building));
 const grid=$('#gateGrid');
 grid.setAttribute('aria-label',buildings[building]+' 탑승구 여러 개 선택');
 grid.innerHTML=gateNumbers[building].map(n=>go('gate:'+n,n,'',`value="${n}" aria-label="${n}번 탑승구"`)).join('');
 grid.scrollTop=0;
 syncGateChoice();
 if(gates.length&&gates.length<gateNumbers[building].length){
  const first=grid.querySelector('[aria-pressed=true]');
  if(first&&first.offsetTop+first.offsetHeight>grid.clientHeight)grid.scrollTop=first.offsetTop-first.offsetHeight;
 }
 grid.onscroll=syncGateJump;
 syncGateJump();
}
function picker(){
 sheet('근무 구역과 시간',`<div class="gateBuildings" role="group" aria-label="근무 건물">${Object.entries(buildings).map(([id,name])=>go('building:'+id,name,'',`value="${id}"`)).join('')}</div>
 <div class="gateStatus"><strong id="gateSelection" aria-live="polite"></strong>${go('gateToggle','','textbtn','id="gateToggle"')}</div>
 <div id="gateGrid" role="group"></div>
 <div class="gateHint">매장 근처 탑승구 · 여러 개 선택${go('gateJump','','textbtn','id="gateJump"')}</div>
${slots(draft,'previewShift')}<div class="pair">${['start','end'].map((k,i)=>`<label>${i?'종료':'시작'}<select id="${k}">${Array.from({length:48},(_,j)=>(j+i)*30).map(n=>`<option value="${n}" ${draft[k]===n?'selected':''}>${hm(n)}</option>`).join('')}</select></label>`).join('')}</div><p>종료 시각에 출발하는 편은 제외해요.</p>${primary('savePick','이 구역으로 보기','check')}`,'','gatePicker');
 showGateGrid();
 for(const k of ['start','end'])$('#'+k).onchange=ev=>{draft[k]=Number(ev.target.value);syncSlots(draft,D.querySelector('.shift7'))}
}
function pickShift(i){
 const p=shifts[i];if(!p)return;
 for(const k of ['start','end']){draft[k]=p[k];$('#'+k).value=p[k]}
 syncSlots(draft,D.querySelector('.shift7'))
}

const prevGate=v=>priorGates.get(flightKey(v)),gateLabel=g=>g?g+'번':'미배정';
function flightRows(rows){return `<div class="entries">${rows.length?rows.map(v=>`<div class="fline"><b>${v[2]}</b><span class="txt"><b>${e(v[4])}</b><small>${e(v[3])}</small></span><span class="token">${gateLabel(v[1])}</span></div>`).join(''):'<p class="muted">선택한 시간과 구역에 배정된 출발 예정편이 없어요</p>'}</div>`}

function mem(){const old=legacyAreas.indexOf(state.area),key=old<0?state.area:String(old);return state.memory[key]??(state.memory[key]={on:0,list:[]})}
function clockStr(s){return fmt(Math.floor(s/60))+':'+fmt(s%60)}
function tick(){let x=$('#timer');if(x&&mem().on)x.textContent=clockStr(Math.max(0,Math.floor((Date.now()-mem().on)/1000)))}
let timerJob;function startTicks(){clearInterval(timerJob);if(page==='store'&&!document.hidden&&mem().on){tick();timerJob=setInterval(tick,1000)}}
window.addEventListener("load",startTicks);document.addEventListener("visibilitychange",startTicks);
function bindSwipe(){}
function logSheet(){const m=mem(),title='바빴던 시간';let dates=m.list.map(([a,b,s,e])=>`<div class="fline"><span class="txt"><small>${new Date(a).toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})} · ${shiftName({start:s,end:e})}</small><b>${time(a)} – ${time(b)}</b></span><b>${Math.floor((b-a)/60000)}분 ${Math.floor((b-a)/1000)%60}초</b></div>`).join('');
 let per=Array.from({length:24},(_,i)=>m.list.filter(([a])=>+time(a).slice(0,2)===i).length),max=Math.max(0,...per);
 sheet(title,`<div class="eyebrow">${areaName()} · 실제 누른 시각</div>${max?`<h3>${per.filter(n=>n===max).length===1?per.indexOf(max)+'시대에 '+max+'번 기록했어요':'여러 시간대에 기록이 있어요'}</h3><div class="freq">${per.map(n=>`<i style="height:${n?100*n/max:3}%;opacity:${n?1:.14}"></i>`).join('')}</div><div class="scales"><span>0시</span><span>12시</span><span>24시</span></div>`:'<h3>줄이 생기면 한 번, 사라지면 한 번</h3>'}<p>이 기기에서 기록한 시작 시각을 시간대별로 모아요. 기록이 없는 시간의 혼잡도는 확인할 수 없어요.</p>${m.on?primary('rush','기록 종료','stop'):primary('rush','지금부터 기록','clock')}${dates}${m.list.length?go('undoLog','마지막 기록 취소','wide textbtn'):''}`)}
function changesSheet(){sheet('탑승구가 바뀐 편',`<div class="eyebrow">${dateLabel} · ${areaName()} · ${span()}</div><p>${compare} 시점의 배정을 비교했어요. 실제 변경 시각은 알 수 없어요.</p>${changed().map(v=>`<div class="fline"><span class="txt"><b>${e(v[4])} · ${v[2]}</b><small>${e(v[3])} · ${atStore(19).includes(v)?(atStore(12).some(x=>flightKey(x)===flightKey(v))?'구역 내 이동':'구역에 추가'):'구역에서 제외'}</small></span><b>${gateLabel(prevGate(v))} → <em>${gateLabel(v[1])}</em></b></div>`).join('')}${primary('handoff','교대 메모로 보기','note')}`)}
function reportText(){
 let deltaRows=changed();return [`${dateLabel} ${areaName()} · ${shiftName(state)} ${span()} ${which==='handoff'?'인계':'마감'}`,gateReady()?`근처 출발 예정 ${atStore(19).length}편 · `+(canCompare()?`배정 변경 ${deltaRows.length}편`:'이전 배정 확인 중'):waiting(),...deltaRows.map(v=>v[3]+' '+v[4]+' '+v[2]+'　'+gateLabel(prevGate(v))+' → '+gateLabel(v[1])),compare,logSummary(),draftNote.trim()].filter(Boolean).join('\n')
}
function previewNote(){sheet(which==='handoff'?'다음 조에 전달':'본사 보고',`<div class="memoTop">${art(0)}<b>탑승구 변경과 대기 기록을<br>한 번에 복사해요</b></div><pre id="reportline">${e(reportText())}</pre><label class="note">현장 메모<textarea rows="3" maxlength="250" id="reportinput" placeholder="고객 정보와 사내 기밀은 제외해 주세요">${e(draftNote)}</textarea></label>${primary('copyReport','문구 복사','copy')}<div class="caption">직접 복사할 때만 전달할 수 있어요</div>`);$('#reportinput').oninput=ev=>{draftNote=ev.target.value;$('#reportline').textContent=reportText()}}
function showPhrases(){const p=PT[topic],l=['ko','en','ja','zh-Hans'][lang];sheet('외국어 응대',`${tabset(PT.map(t=>t.label),topic,'topic')}${tabset(['한국어','English','日本語','中文'],lang,'lang')}<div class="qshow" lang="${l}"><h3>${p.q[lang]}</h3>${p.choices.map((r,i)=>go('answer:'+i,r[lang]+arrow,'option')).join('')}</div><p class="caption">손님이 고르면 직원에게 한국어로 보여요</p>`)}
function storeAction(a,v){
 if(a==='shift7')updateStore(+v);
 else if(a==='previewShift')pickShift(+v);
 else if(a==='changes')changesSheet();
 else if(a==='pick'){
  draft={building:selection.building,gates:[...selection.gates],start:state.start,end:state.end,choices:{}};
  picker();
 }
 else if(a==='building'){
  if(v!==draft.building&&Object.hasOwn(buildings,v)){
   draft.choices[draft.building]=draft.gates;
   draft.building=v;draft.gates=draft.choices[v]??[];
   showGateGrid();
  }
 }
 else if(a==='gateJump'){
  const grid=$('#gateGrid'),end=$('#gateJump').value==='last';
  grid.scrollTop=end?grid.scrollHeight:0;
  (end?grid.lastElementChild:grid.firstElementChild)?.focus({preventScroll:true});
  syncGateJump();
 }
 else if(a==='gate'||a==='gateToggle'){
  const ordered=gateNumbers[draft.building];
  if(a==='gateToggle')draft.gates=draft.gates.length?[]:[...ordered];
  else draft.gates=ordered.filter(n=>draft.gates.includes(n)!==(n===Number(v)));
  syncGateChoice();
 }
 else if(a==='savePick'){
  if(!draft.gates.length)return true;
  draft.start=+$('#start').value;draft.end=+$('#end').value;
  if(!validShift(draft)){toast('종료 시각을 시작보다 늦게 골라 주세요');return true}
  const key=areaKey(draft);
  if(state.area!==key&&mem().on){toast('다른 구역으로 바꾸기 전에 기록을 종료해 주세요');return true}
  selection={building:draft.building,gates:draft.gates};
  state.area=key;state.start=draft.start;state.end=draft.end;
  save();closeSheet();render(true);startTicks();if(page!=='store')goto('store');
 }
 else if(a==='rush'){let m=mem(),t=Date.now();if(m.on){m.list.unshift([m.on,t,m.shiftStart,m.shiftEnd]);m.list=m.list.slice(0,100);m.on=0;toast('바빴던 시간을 기록했어요')}else{m.on=t;m.shiftStart=state.start;m.shiftEnd=state.end;toast('지금부터 시간을 기록해요')}save();closeSheet();render();startTicks();$('.rush')?.classList.add('revealed')}
 else if(a==='logs')logSheet();
 else if(a==='undoLog'){mem().list.shift();save();render();logSheet()}
 else if(a==='listflights'){sheet('근무 구역 배정표',`<div class="eyebrow">${areaName()} · ${span()}</div>${canCompare()?tabset([stamp(schedule.previous).slice(-5)+' 수집',collected.slice(-5)+' 수집'],1,'fday'):''}<div id="flightrows">${gateReady()?flightRows(atStore(19)):waiting()}</div><p class="caption">${collected} · 출발 예정 기준</p>${primary('reload','다시 확인하기')}`)}
 else if(a==='fday'){$('#flightrows').innerHTML=flightRows(atStore(+v?19:12));D.querySelector('.segments').outerHTML=tabset([stamp(schedule.previous).slice(-5)+' 수집',collected.slice(-5)+' 수집'],+v,'fday')}
 else if(a==='handoff'||a==='report'){draftNote='';which=a;previewNote()}
 else if(a==='copyReport')copyText(reportText());
 else if(a==='phrases'||a==='lang'||a==='topic'){if(a==='topic')topic=+v;if(a==='lang')lang=+v;showPhrases()}
 else if(a==='answer'){const pt=PT[topic];sheet('손님의 답변',`<div class="eyebrow">${pt.name}</div><div class="replycard"><small>${pt.choices[v][lang]}</small><h3>${pt.choices[v][0]}</h3></div><p>${pt.tips[v]}</p>${primary('phrases','다시 보여주기','chat')}`,'phrases')}
 else return false;return true
}

const guide='https://www.airport.kr/sites/co_ko/down/tenant_guide_book.pdf#page=';
const glossary=[
 ['에어 · A/S','에어사이드 · 보호구역','Airside. 인천공항에서 출입을 통제하는 구역이에요. 직원은 본인에게 허가된 범위에서만 업무를 볼 수 있어요.'],
 ['랜드 · L/S','랜드사이드 · 일반지역','Landside. 출국장 보안검색 전 체크인 홀과 같은 일반지역이에요. 직원 전용 공간은 별도 권한이 필요할 수 있어요.'],
 ['T1 · T2','제1·제2여객터미널','서로 다른 터미널이에요. 같은 층과 매장명이라도 집합 터미널과 근무지가 같은지 확인해요.'],
 ['탑승동','여객터미널 본관과 별도인 건물','탑승동은 건물 이름이에요. 근무표에 탑승동이라고 적혀 있으면 본관 집합인지 탑승동 집합인지 확인해요.'],
 ['게이트 · GATE','탑승구','항공편이 배정되는 탑승구예요. 우리 매장에서는 가까운 탑승구 번호로 주변 출발편을 묶어요.'],
 ['계류장','항공기를 세워 두고 작업하는 구역','항공기가 머무는 동안 지상 조업을 하는 곳이에요. 항공기가 뜨고 내리는 활주로와 구별해요.'],
 ['정규·임시 출입증','보호구역 업무를 위한 출입증','근무 목적과 기간에 따라 발급 종류가 달라요. 임시 출입 시 인솔 조건과 허가 범위를 담당자에게 확인해요.'],
 ['테일게이팅','개별 확인 없이 뒤따라 출입하는 행위','동료가 문을 열어도 각자 출입 확인을 받아야 해요. 문이 닫힌 뒤 잠겼는지 확인해요.'],
 ['주기장','항공기가 머무는 자리','항공기를 세워 두는 자리예요. 직원이 매장 위치를 말할 때 쓰는 탑승구 번호와 구분해요.'],
 ['지상조업','다음 운항을 준비하는 지상 작업','항공기가 도착해 다시 출발하기까지 짐을 내리고 싣거나 기내를 정리하는 등의 작업이에요.'],
 ['ETD','예상 출발 시각','Estimated Time of Departure. 지연 등으로 바뀔 수 있어요. 매장에서는 탑승구나 출발 예정 시각이 바뀌었는지 확인해요.'],
 ['공동운항','한 항공편을 여러 편명으로 표시','같은 출발 시각에 여러 편명이 보여도 실제로는 한 편일 수 있어요. 노선 차트는 실제 운항편 단위로 집계해요.']
];
const starter=[
 ['meet','집합 터미널과 근무 구역','T1·T2·탑승동과 에어·랜드 구분','처음 만나는 장소와 실제 근무지가 다를 수 있어요. 터미널, 층, 만날 곳과 보호구역 출입 여부를 확인해요.','어느 터미널 몇 층에서 만나나요? 집합 장소는 일반지역인가요, 보호구역인가요?',18],
 ['id','신분증 챙기기','출입증 사진 촬영이 있다면 필수','출입증관리센터에서 사진을 찍을 때 신분증을 지참해요. 인정되는 신분증 종류와 방문 일정은 담당자에게 확인해요.','출입증 사진 촬영 일정이 있나요? 어떤 신분증을 가져가면 될까요?',18],
 ['pass','공항 출입증과 보안교육','허가 구역·교육·인솔 여부 확인','일반 신분증으로 공항 출입증을 대신할 수 없어요. 발급 전이라면 진입 전에 담당자와 절차를 확인하세요. 출입증은 상반신에 잘 보이게 달고 다른 사람에게 빌려주지 않아요.','보안교육과 출입증 발급은 어디까지 진행됐나요? 인솔이 필요한가요?',18],
 ['bag','가방 속 위해물품 확인','커터칼날·다목적칼·작업 공구 등','허가받지 않은 위해물품은 보호구역에 반입할 수 없어요. 업무용이라도 개인 판단으로 들고 들어가지 말고 반입 승인과 관리 절차를 먼저 확인해요. 예시는 전체 목록이 아니에요.','업무용 도구는 매장에서 지급하나요? 반입 승인이 필요한 물품이 있나요?',31],
 ['door','보안검색과 개별 출입','앞사람을 따라 들어가지 않기','보안요원의 안내와 검색에 협조하고 각자 출입 확인을 받아요. 출입증을 잃어버리면 즉시 담당자와 출입증관리센터에 신고하세요.','출입증 분실이나 출입 문제가 생기면 누구에게 연락하면 되나요?',19],
 ['land','직원 전용 공간 출입 확인','사무실·창고 출입 권한과 연락처','일반지역 안에도 출입을 제한하는 공간이 있어요. 창고와 사무실 출입 절차를 담당자에게 확인해요. 보호구역 지원 근무가 생기면 필요한 허가를 따로 확인하세요.','직원용 공간에 들어갈 때 어떤 확인이 필요한가요?',18]
];
const quiz=[
 ['매장용 커터칼날이 가방에 있어요','보호구역 근무를 앞두고 반입 승인을 확인하지 못했어요.',['업무용이니 그대로 들어가요','반입을 멈추고 담당자에게 확인해요'],1,'커터칼날은 위해물품에 포함돼요. 업무용도 승인 절차를 확인해야 해요.',31],
 ['“오늘은 랜드에서 만나요”','여기서 랜드는 어디일까요?',['일반지역','보호구역'],0,'랜드는 L/S, 일반지역이에요. 에어는 A/S, 보호구역이에요.',39],
 ['출입증을 집에 두고 왔어요','보호구역 안에서 근무하는 날이에요.',['동료 출입증을 잠깐 빌려요','출입을 멈추고 담당자에게 연락해요'],1,'출입증은 빌리거나 빌려줄 수 없어요. 개별 출입 절차를 따라요.',18]
];
const areaMode=()=>state.side??0, steps=()=>starter.filter(([id])=>areaMode()===2?['meet','id','land'].includes(id):id!=='land');
const dayCount=()=>steps().filter(r=>state.checks.includes(r[0])).length;
function progressList(){
 const n=dayCount(),s=steps();
 return `<div class="subhead"><h2>출근 전 확인</h2><b>${n} / ${s.length}</b></div><div class="progress"><i style="width:${100*n/s.length}%"></i></div>
 ${s.map(([id,name,tip])=>`<div class="prepRow">${go('mark:'+id,ic('check',17),'mark',`aria-pressed="${state.checks.includes(id)}" aria-label="${name} 확인"`)}${go('item:'+id,`<span class="txt"><b>${name}</b><small>${tip}</small></span>${arrow}`,'prepItem')}</div>`).join('')}
 ${go('ask',ic('chat',18)+(n===s.length?'확인한 내용 다시 보기':'남은 질문을 담당자에게 물어보기'),'softaction')}`
}
function dayPage(){
 return head('공항 첫 출근','guide','공식 안내')+`<div class="grid daygrid"><div><div class="card">${scene(2,'인천공항 근무 준비','에어와 랜드,<br>어디서 일하나요?',go('words','공항 용어 보기'+arrow,'artlink'))}
 <div class="inside">${tabset(['아직 몰라요','에어 · A/S','랜드 · L/S'],areaMode(),'side')}
 <p class="tip">${['에어는 보호구역, 랜드는 일반지역이에요. 집합 장소와 근무 구역을 각각 확인해요.','보호구역이에요. 허가된 출입증과 가방 속 위해물품을 확인하세요.','일반지역이에요. 직원 전용 사무실이나 창고는 별도 권한이 필요할 수 있어요.'][areaMode()]}</p>
 <div id="prep">${progressList()}</div></div></div>
 <p class="fine">개인 확인용이에요. 출입 허가와 필수 교육은 소속 담당자와 공항의 최신 안내를 따라 주세요.</p></div>
 <div class="right"><article class="card inside"><div class="subhead"><h2>가방에 넣어도 될까요?</h2>${ic('book')}</div><p class="tip">보호구역으로 가져갈 물건을 눌러 보세요</p><div class="chips">${['커터칼날','작업 공구','신분증','기타 물품'].map((v,i)=>go('bag:'+i,v)).join('')}</div></article>
 ${section('현장 용어',glossary.slice(0,2).map(([t,d],i)=>row('word:'+i,i?'pin':'plane',t,d)).join(''),go('words','전체 '+glossary.length+'개'+arrow,'textbtn'))}
 ${section('첫 근무 상황 연습',quiz.map(([q],i)=>row('quiz:'+i,'chat',q,'',state.quiz.includes(i)?'완료':'')).join(''))}
 ${go('guide','인천공항 공식 지침 확인'+arrow,'wide textbtn')}</div></div>`
}
function showWords(){
 sheet('공항에서 쓰는 말',`<input class="findWord" placeholder="에어, 랜드, 탑승동…" aria-label="공항 용어 찾기"><div id="lex"></div>`)
 const draw=()=>{let query=$('.findWord').value.toLowerCase().replace(/[\s/]/g,'');$('#lex').innerHTML=glossary.map(([t,d,def])=>[t,d,def].join('').toLowerCase().replace(/[\s/]/g,'').includes(query)?`<details class="word"><summary>${t}<small>${d}</small></summary><p>${def}</p></details>`:'').join('')||'<p>일치하는 용어가 없어요</p>'};draw();$('.findWord').oninput=draw
}
function dayAction(a,v,w){
 const item=starter.find(t=>t[0]===v);
 if(a==='side'){state.side=+v;save();render();$('.segments [aria-pressed=true]')?.focus({preventScroll:true})}
 else if(a==='mark'){const oldWidth=$('#prep .progress i')?.style.width;state.checks=state.checks.includes(v)?state.checks.filter(id=>id!==v):[...state.checks,v];save();closeSheet();$('#prep').innerHTML=progressList();progressMove(oldWidth,v);$('button[data-act="mark:'+v+'"]').focus({preventScroll:true})}
 else if(a==='item'){sheet(item[1],'<p>'+item[3]+'</p>'+(v==='bag'?'<div class="chips">'+['커터칼날','작업 공구','기타 물품'].map((name,i)=>go('bag:'+(i===2?3:i),name)).join('')+'</div>':'')+link('인천공항 입주자 가이드',guide+item[5])+primary('mark:'+v,state.checks.includes(v)?'확인 취소':'확인했어요','check'))}
 else if(a==='ask'){const missing=steps().filter(r=>!state.checks.includes(r[0]));const qs=missing.length?missing:steps();sheet(missing.length?'담당자에게 물어볼 말':'전체 질문 다시 보기','<pre id="askText">안녕하세요. 첫 출근 준비 중이라 몇 가지 여쭤봅니다.\n\n'+qs.map(r=>r[4]).join('\n\n')+'</pre>'+primary('copyAsk','질문 복사','copy')+'<p>직접 복사해서 전달할 수 있어요</p>')}
 else if(a==='copyAsk')copyText($('#askText').textContent)
 else if(a==='words')showWords()
 else if(a==='word')sheet(glossary[v][0],'<h3>'+glossary[v][1]+'</h3><p>'+glossary[v][2]+'</p>'+primary('words','다른 용어 보기'))
 else if(a==='guide')sheet('인천공항 공식 안내','<p>소속 업체의 담당자와 공항의 최신 지침을 확인하세요. 이 체크리스트는 출입 자격을 판정하지 않아요.</p>'+link('출입증 발급·신분증·보안교육',guide+18)+link('분실 신고와 출입증 구분',guide+19)+link('보호구역 위해물품 반입 승인',guide+31)+link('주기장과 운항 시각 용어 · 인천공항 A-CDM','https://airinfo.airport.kr/sites/co_ko/down/A-CDM_Operation_Manual_KOR.pdf')+link('인천공항 출입증관리시스템','https://pass.airport.kr/'))
 else if(a==='bag'){sheet(['커터칼날','작업 공구','신분증','기타 물품'][v],'<h3>'+['승인 없이 반입 금지','공구별 승인 여부 확인','사진 촬영 때 챙기세요','반입 전 확인하세요'][v]+'</h3><p>'+[starter[3][3],'승인이 필요한 공구가 있어요. 반입 전에 담당자에게 품명과 규격을 알려 승인·등록 여부를 확인하세요.','출입증관리센터 사진 촬영 시 필요해요. 공항 출입증과 용도가 달라요.','이 목록에 없는 물건도 제한될 수 있어요. 물품명과 용도를 소속 담당자나 현장 보안요원에게 확인하세요.'][v]+'</p>'+link('공식 안내 원문',guide+(v==='2'?18:31)))}
 else if(a==='quiz'||a==='replyQ'){
 const [t,desc,opts,ans,why,p]=quiz[v],done=a==='replyQ',ok=done&&+w===ans;
 if(ok&&!state.quiz.includes(+v)){state.quiz.push(+v);save();render()}
 sheet('현장 연습 '+(+v+1)+' / '+quiz.length,'<h3>'+t+'</h3><p>'+desc+'</p>'+opts.map((op,i)=>go('replyQ:'+v+':'+i,op,'quizOpt '+(done&&ans===i?'correct':''))).join('')+(done?'<h3>'+(ok?'맞아요':'기억해 두세요')+'</h3><p>'+why+'</p>'+link('공식 안내 원문',guide+p)+primary(ok?(+v===2?'close':'quiz:'+(+v+1)):'quiz:'+v,ok?(+v===2?'연습 마치기':'다음 상황'):'다시 풀기'):''))
 }else return false;return true
}
const channel='https://www.shilladfs.com/estore/kr/ko/', found={KRW:krw}, units={KRW:'원',CNY:'위안',JPY:'엔'};
const areas=[['JP','일본'],['CN','중국 본토'],['SEA','동남아'],['AMERICAS','미주']], cats=['화장품','주류','럭셔리'], labels=[['단품','세트'],['한 병','묶음'],['기본형','다른 모델']];
let term=state.term==='T2'?'T2':'T1',cat=[0,1,2].includes(state.cat)?state.cat:0,inputs=[['',''],['',''],['','']],region='KRW';
const nowS=()=>({total:regional('all').length,groups:Object.fromEntries(areas.map(([key])=>[key,regional(key).length]))}), pct=(v,b)=>b?Math.round(100*v/b)+'%':'확인 중', q=n=>n.toLocaleString('ko-KR',{minimumFractionDigits:2,maximumFractionDigits:2});
const regional=(r=region)=>today.flights.filter(a=>(term==='T1'?a[0]!=='T2':a[0]==='T2')&&(r==='all'||r===a[6]||r==='others'&&!areas.find(t=>t[0]===a[6])));
function valid(){return dataReady()&&regional('all').length>0}
function fxOK(){return currentDay()===day&&Number.isFinite(krw)&&krw>0}
function tabset(opts,at,act,cl=''){return `<div class="segments ${cl}" style="--at:${at};--n:${opts.length}">${opts.map((n,i)=>go(act+':'+i,n,'','aria-pressed="'+(i===at)+'"')).join('')}</div>`}
const termTabs=()=>tabset(['T1','T2'],term==='T1'?0:1,'ter','terms');
const ti=()=>term==='T1'?'T1 본관·탑승동':'T2';
function topRoutes(){
 let g=nowS().groups,arr=areas.map(([k,n])=>[n,g[k],k]).sort((a,b)=>b[1]-a[1]);return arr
}
const quoteCurrency=k=>k==='JP'?'JPY':k==='CN'?'CNY':'KRW';
function rushHour(rows){const h=Array(24).fill(0);rows.forEach(r=>h[parseInt(r[2])]++);const max=Math.max(...h), i=h.indexOf(max);return {i,max,text:fmt(i)+'–'+fmt(i+1)+'시 '+max+'편'}}
function opportunity(rows,k){
 if(!rows.length||k==='others')return '';
 const key=quoteCurrency(k),pk=rushHour(rows);
 return '<div class="routeLead"><div class="eyebrow">출발 예정편이 가장 많은 시간</div><h3>'+pk.text+'</h3><p>'+(found[key]?'1달러당 '+q(found[key])+units[key]+(key==='KRW'?' · 인터넷면세점 표시 기준':' · 직접 입력'):'면세환율 확인 중')+'</p>'+primary('forRegion:'+k, (key==='KRW'?'원화':key==='CNY'?'위안화':'엔화')+'로 판매가 비교하기','arrow')+'</div><p class="caption">출발 예정시각 기준이에요. 매장 방문 시각과 손님의 결제 통화는 알 수 없어요.</p>';
}
const converted=val=>Object.keys(units).filter(k=>found[k]>0).map(k=>[k,Math.round(Math.round(val*100)*Math.round(found[k]*100)/100)/100]);
function outputAmount(){
 if(!fxOK())return '<p class="muted">확인 중 · 마지막 확인 '+checked+'</p>';
 let [a,b]=inputs[cat];if(!a&&!b)return '<p class="howto">달러 판매가를 입력하면 확인된 통화로 보여 드려요</p>';
 if([a,b].some(v=>v&&(!/^\d{1,7}(\.\d{1,2})?$/.test(v)||+v<=0)))return '<p class="warn">0보다 큰 금액을 소수 둘째 자리까지 입력해 주세요</p>';
 const both=!!a&&!!b, vv=both?Math.abs(b-a):Number(a||b), tag=both?'두 가격 차이':labels[cat][a?0:1]+' 환산액';
 return `<div class="moneyans"><small>${tag}　$${q(vv)}</small>${both?'<span class="priceDiff">'+labels[cat][1]+' 기준 한 건당 '+(a*1===b*1?'동일':q(vv)+'달러 '+(+b>+a?'증가':'감소'))+'</span>':''}${converted(vv).sort((a,b)=>Number(b[0]===quoteCurrency(region))-Number(a[0]===quoteCurrency(region))).map(([k,v])=>`<b>${q(v)}${units[k]}</b>`).join('')}${both?`<details><summary>각 상품의 환산액</summary>${[a,b].map((v,i)=>`<p>${labels[cat][i]}　$${q(+v)}<br>${converted(v).map(([key,val])=>q(val)+units[key]).join(' · ')}</p>`).join('')}</details>`:''}</div>`
}
function priceBlock(){
 return `<article class="card price" id="pricing"><div class="pricehead"><div><p class="eyebrow">판매가 비교 · ${({JP:'엔화',CN:'위안화'})[region]||'원화'} 우선</p><h2>${['세트로 사면 얼마 차이죠?','묶음과 한 병, 차이는요?','두 모델은 얼마 차이죠?'][cat]}</h2></div></div>${tabset(cats,cat,'cat')}<div class="pair">${labels[cat].map((t,i)=>`<label>${t}<span><i>$</i><input inputmode="decimal" autocomplete="off" aria-label="${t} 달러 판매가" maxlength="10" type="text" data-price="${i}" placeholder="판매가" value="${e(inputs[cat][i])}"></span></label>`).join('')}</div><div id="result" aria-live="polite">${outputAmount()}</div><div class="caption">매장 결제액은 할인과 적용 환율에 따라 달라요</div></article>`
}
function otherPage(){return briefPage()}
function detail(){sheet('계산 기준',`<h3>선택한 날과 얼마가 달라졌나요?</h3><p>‘7일 흐름’은 오늘과 선택한 날을 비교해요. ‘전날 비교’에서는 선택한 날의 금액에서 바로 전날 금액을 뺍니다.</p><p>할인한 달러 금액을 센트 단위로 반올림한 뒤 날짜별 인터넷면세점 환율을 적용합니다. 100달러는 입력 예시예요. 매장 환율과 결제 수단에 따라 실제 금액은 달라질 수 있어요.</p><p>위안·엔은 공식 면세점에 표시된 1달러당 금액을 직접 입력할 때만 계산해요. 이 화면을 닫으면 지워집니다.</p>${link('인터넷면세점 원화 표시값',channel)}${link('일별 면세환율 기록','/api/live/duty-free-exchange/recent')}`)}
function fxview(){sheet('달러 기준 면세환율',`<p>인터넷면세점의 오늘 표시값을 확인한 뒤 1달러당 금액을 적어 주세요.</p><div class="manual-fx">${['CNY','JPY'].map(k=>`<label>${k}<input inputmode="decimal" id="${k}" maxlength="10" placeholder="확인 중" value="${found[k]||''}"></label>`).join('')}</div>${link('중국어몰 면세환율 확인','https://www.shilladutyfree.cn/estore/kr/zh/')}${link('일본어몰 면세환율 확인','https://www.shilladfs.com/estore/kr/ja/')}${primary('applyRates','적용하기')}`)}
function otherAction(a,v){if(a==='ter'){term=+v?'T2':'T1';state.term=term;save();render();main.querySelector('.grid')?.classList.add('revealed');document.querySelector('.terms [aria-pressed=true]')?.focus({preventScroll:true})}
 else if(a==='region'||a==='block'){let block=a==='block',rows=block?regional('all').filter(z=>Math.floor(+z[2].slice(0,2)/2)===+v):regional(v);sheet((block?fmt(+v*2)+'–'+fmt(+v*2+2)+'시':areas.find(d=>d[0]===v)?.[1]||'그 외')+' · '+rows.length+'편',`<div class="caption">${ti()} · ${dateLabel} 출발 예정 · ${collected} 수집</div>${block?'':opportunity(rows,v)}${flightRows(rows)}`)}
 else if(a==='cat'){cat=+v;state.cat=cat;save();render();$('.price').classList.add('revealed')}
 else if(a==='fxview')fxview();else if(a==='detail')detail();
 else if(a==='applyRates'){
 const raw=['CNY','JPY'].map(k=>$('#'+k).value.trim());
 if(raw.some(x=>x&&(!/^\d{1,5}(\.\d{1,2})?$/.test(x)||+x<=0)))return toast('0보다 큰 금액을 소수 둘째 자리까지 입력하세요');
 found.CNY=+raw[0];found.JPY=+raw[1];closeSheet();render();
 }
 else if(a==='calc'||a==='forRegion'){closeSheet();if(a==='forRegion')region=v;if(page!=='brief'){goto('brief')}else render();setTimeout(()=>{const b=$('#pricing');if(b){b.scrollIntoView({block:'center',behavior:state.slow||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});b.querySelector('input').focus({preventScroll:true})}},90)}

}
document.addEventListener('input',ev=>{const p=ev.target;if(p.hasAttribute('data-price')){inputs[cat][+p.dataset.price]=p.value;$('#result').innerHTML=outputAmount()}});

const cash=v=>Number(v).toLocaleString('ko-KR',{maximumFractionDigits:2}), won=v=>cash(v)+'원';
let dollars='100',refDay=index;
const ratesOK=()=>fxOK()&&days.length===7&&days.every(d=>d.krwPerUsd>0)&&days[6].krwPerUsd===krw;
const art=i=>$('#'+['terminal','storeArt','badge'][i]).innerHTML;
function head(title,a,t){return `<div class="pagehead"><h1>${title}</h1>${go(a,t+ic(a==='pick'?'down':'next',14),'pill')}</div>`}
function scene(i,k,title,opt=''){return `<div class="quietHero scene8 sceneKind${i}"><div class="scCopy"><small>${k}</small><h2>${title}</h2>${opt}</div>${art(i)}</div>`}
function logSummary(){
 const m=mem(),dateStr=t=>new Date(t).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',second:'2-digit'});
 const lines=m.list.filter(([a, ,start,end])=>new Date(a+32400000).toISOString().startsWith(day)&&start===state.start&&end===state.end).slice(0,3).map(([a,b])=>dateStr(a)+' → '+dateStr(b));
 if(m.on&&new Date(m.on+32400000).toISOString().startsWith(day)&&m.shiftStart===state.start&&m.shiftEnd===state.end)lines.unshift(dateStr(m.on)+'부터 기록 중');
 return lines.length?'\n직접 기록한 대기 줄 · 최근 기록(실제 시각)\n'+lines.join('\n'):''
}
function storeSummary(){
 if(!gateReady())return `<h2 class="storeTitle">${waiting()}</h2>${dataReady()?'<p class="tip">선택한 근무 시간의 탑승구 배정을 기다리고 있어요</p>':''}<p class="tip">마지막 수집 ${collected}</p>${go('reload','다시 확인하기','softaction')}`;
 const pending=changed(),fl=atStore(19),group=pending.length?pending.slice(0,4):fl.slice(0,2);
 return ` <div class="eyebrow">${dateLabel} 출발 예정<span>${compare}</span></div>
 <h2 class="storeTitle">근처 출발 ${fl.length}편${pending.length?' · <em>변경 '+pending.length+'편</em>':''}</h2>
 <p class="tip">${pending.length?'선택한 시간대의 탑승구 배정을 비교했어요':canCompare()?'비교 가능한 편에서 배정 변경이 없어요':'이 기기에서 다음 수집본을 열면 변경을 비교해요'}</p>
 ${group.map(v=>go(pending.length?'changes':'listflights',`<strong>${v[2]}</strong><span>${e(v[4])}</span><b>${pending.length?'<s>'+gateLabel(prevGate(v))+'</s> → ':''}<em>${gateLabel(v[1])}</em></b>${ic('next',14)}`,'changeLine')).join('')}
 ${go(pending.length?'changes':'listflights',`${pending.length?'변경 내역 전체 보기':'전체 '+fl.length+'편 보기'} ${arrow}`,'softaction')}
 <p class="fine">${storeResult().unassigned?'탑승구가 확인된 편만 집계했어요.':'배정표는 수집 시점 기준이에요.'} 실제 운항과 다를 수 있어요.</p>
`
}
function storePage(){
 const m=mem(),busy=m.on;
 return head('우리 매장','howStore','사용법')+`<div class="grid storegrid"><div>
 <article class="card">${scene(1,'근무 시작 전','바뀐 탑승구를<br>다음 조에 알려요',go('pick','탑승구 고르기'+arrow,'artlink'))}
 <div class="inside storeCore">${go('pick',ic('pin',18)+'<b>'+areaName(true)+'</b><span>'+span()+'</span>'+ic('down',15),'setArea')}
 ${slots(state,'shift7')}
 <div class="workbar">${go('listflights',ic('plane',21)+'출발편 보기')}${go('rush',ic(busy?'stop':'clock',21)+(busy?'기록 종료':'대기 줄 기록'),'rush')}${go('handoff',ic('note',21)+'교대 메모')}</div>
 ${busy?'<div class="running">'+shiftName({start:m.shiftStart,end:m.shiftEnd})+' · 대기 줄 기록 중 <b id="timer">00:00</b></div>':''}
 <div id="shiftReview" aria-live="polite">${storeSummary()}</div>
 </div></article></div><div class="right">
 <article class="card inside shift"><div class="eyebrow">근무 중 ${go('logs','기록 '+m.list.length+'건'+arrow,'textbtn')}</div><h2>${busy?'줄이 사라지면 멈춰요':'줄이 생기면 눌러요'}</h2>
 <p class="tip">기록을 시작한 근무조의 메모에 남아요</p>
 ${go('rush',ic(busy?'stop':'clock',21)+(busy?'대기 줄 기록 종료':'대기 줄 기록 시작'),'primary rush '+(busy?'active':''))}
 ${go('phrases',ic('chat',21)+'외국어로 손님 응대하기'+arrow,'service')}</article>
 <article class="card inside shift"><div class="eyebrow">교대할 때</div><h2>다음 조에 남길 메모</h2><p class="tip">배정 내역과 대기 기록을 모았어요. 남은 일만 덧붙여 복사하세요.</p>
 ${go('handoff','교대 메모 미리보기'+arrow,'softaction')}${go('report','마감 보고 만들기'+arrow,'textbtn wide')}</article>
 </div></div>`
}
function routesChart(){
 const all=nowS(),rs=[...topRoutes(),['그 외',regional('others').length,'others']];
 return `<article class="card inside routebox"><div class="subhead"><h2>어디로 많이 떠날까?</h2>${termTabs()}</div><p class="tip">${ti()} · ${dateLabel} ${valid()?'출발 예정 '+all.total+'편':'확인 중'} · ${collected} 수집</p>
 ${valid()?rs.map(([name,c,k])=>go('region:'+k,`<b>${name}</b><span class="track"><i style="width:${100*c/all.total}%"></i></span><span>${c}편</span><strong>${pct(c,all.total)}</strong>${ic('next',13)}`,'regionRow')).join(''):''}
 <p class="fine">전체 출발편 중 목적지별 비중이에요. 승객 국적이나 매장 매출은 알 수 없어요.</p></article>`
}
function v3action(a){
 if(a==='howStore')sheet('우리 매장 사용법','<h3>출근 전 · 근처 출발편</h3><p>매장에서 가까운 탑승구 번호와 근무 시간을 고르면 해당 시간에 출발할 편만 모여요. 출발편 수로 실제 방문객 수를 예측하지 않아요.</p><h3>근무 중 · 줄 기록</h3><p>줄이 생기면 시작을, 사라지면 종료를 눌러요. 구역별로 이 기기에 저장돼요.</p><h3>교대할 때 · 메모 복사</h3><p>탑승구 변경과 대기 줄 기록을 모은 메모에 할 일을 적고 직접 복사해 다음 조에 전달해요. 자동으로 전송되지 않아요.</p>'+primary('pick','우리 매장 탑승구 고르기'))
 else return false;return true
}
let rebate=0,budget='150000',unitView=0,daily6=mode,activeChart6=null;
const validPrice=()=>/^\d{1,6}(\.\d{0,2})?$/.test(dollars)&&+dollars>0;
const moneyCents=()=>Math.round(Math.round(+dollars*100)*(100-rebate)/100);
const asWon=(c,r)=>Math.round(c*Math.round(r*100)/100)/100;
const cashPrice=i=>asWon(moneyCents(),days[i].krwPerUsd);
function limitText(){
 if(!fxOK())return '면세환율 확인 중';
 if(!/^\d{1,9}$/.test(budget)||+budget<=0)return '원화 예산을 입력하세요';
 const limit=Math.floor(+budget*10000/Math.round(found.KRW*100));
 return '환산액 기준 <b>$'+q(limit/100)+'</b>까지'
}

function briefPage(){
 return `<div class="grid moneyPage"><div><div class="card fx8card">${scene(0,dateLabel+' · 1달러',fxOK()?q(found.KRW)+'<span>원</span>':'확인 중',`<span class="same8">${ratesOK()?(days[6].krwPerUsd===days[5].krwPerUsd?'전날과 같아요':cash(Math.abs(days[6].krwPerUsd-days[5].krwPerUsd))+'원 '+(days[6].krwPerUsd>days[5].krwPerUsd?'상승':'하락')):'마지막 확인 '+checked}</span>`)}<div class="inside sixMoney">
 <div class="subhead"><h2>달러 판매가</h2>${go('detail','계산 기준'+arrow,'textbtn')}</div>
 <div class="dollarInput"><label><span>USD</span><input id="amount" inputmode="decimal" maxlength="9" autocomplete="off" aria-label="할인 전 달러 판매가" value="${e(dollars)}"></label><span>달러</span></div>
 <div class="rebates">${[0,5,10,15,20].map(n=>go('saveOff:'+n,n?n+'%':'할인 없음','',`aria-pressed="${n===rebate}"`)).join('')}</div>
 <div class="sixModes">${tabset(['원화 가격','면세환율'],unitView,'unit','unitTabs')}<span>최근 7일</span></div>
 <div id="chartHost"></div>
 <div id="readNote" class="k6meta"></div></div>
 </div>
  <div class="card inside budget"><h2>예산 안에서 얼마까지?</h2><label class="budgetBox"><input inputmode="numeric" id="budget" aria-label="원화 예산" maxlength="9" value="${e(budget)}">원</label><div id="howmuch">${limitText()}</div><p class="tip">할인 후 달러 결제액 기준이에요. 실제 금액은 매장 적용 환율과 결제 수단에 따라 달라요.</p></div></div>
 <div class="right"><div class="card inside altfx"><div class="subhead"><h2>위안·엔 환산</h2>${go('fxview','면세환율 입력'+arrow,'textbtn')}</div><div id="otherFX"></div><p class="tip">직접 입력한 당일 면세환율만 적용해요</p></div>${priceBlock()}${routesChart()}</div></div>`
}
function drawCurrency(animate=false){
 const host=$('#chartHost');if(!host)return;
 const validInput=validPrice(),ready=validInput&&fxOK(),rate=unitView===1;
 if(activeChart6&&!host.querySelector('.kt6')){activeChart6.destroy();activeChart6=null}
 const error=!ratesOK()?'면세환율 확인 중 · 마지막 확인 '+checked:!validInput&&!rate?'달러 금액은 0보다 크게, 소수 둘째 자리까지 입력하세요':'';
 if(error){activeChart6?.destroy();activeChart6=null;host.innerHTML='<div class="k6error" role="status"> '+(ready&&!rate?won(asWon(moneyCents(),krw))+' · 7일 자료 확인 중':error)+'</div>'}
 else{
   const opt={values:rate?days.map(d=>d.krwPerUsd):days.map((d,i)=>cashPrice(i)),rate,caption:rate?'1달러 기준':(rebate?'할인 후 ':'')+'$'+cash(moneyCents()/100),animate};
   if(!activeChart6)activeChart6=koretailChart(host,{...opt,days,index:refDay,mode:daily6,slow:()=>state.slow,onSelect:(i,b)=>{refDay=i;daily6=b}});
   else activeChart6.update(opt);
 }
 $('#otherFX').innerHTML=ready?converted(moneyCents()/100).slice(1).map(([k,n])=>'<strong>'+q(n)+units[k]+'</strong>').join('')||'확인 중':'확인 중';
 $('#readNote').innerHTML=`<span>인터넷면세점 기준</span><span>${checked} 확인</span>`;
 if(!ratesOK())$('#readNote').innerHTML='';
}
function moneyAction(a,v){
 if(a==='saveOff'){
   rebate=+v;$$('.rebates button').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.act.split(':')[1]===rebate)));if(unitView===1)moneyAction('unit','0');else drawCurrency(true);
 } else if(a==='unit'){
  unitView=+v;$('.unitTabs').style.setProperty('--at',v);$$('.unitTabs button').forEach((b,i)=>b.setAttribute('aria-pressed',i===unitView));drawCurrency(true);
 }else return false;return true;
}
document.addEventListener('input',ev=>{
 if(ev.target.id==='amount'){dollars=ev.target.value;if(unitView===1)moneyAction('unit','0');else drawCurrency()}
 if(ev.target.id==='budget'){budget=ev.target.value;$('#howmuch').innerHTML=limitText()}
});
render(true);parent.postMessage('commute-ready',window.origin);
function still(){return state.slow||matchMedia('(prefers-reduced-motion: reduce)').matches}
function glideIn(el,keyframes,ms=270){
 if(el&&!still())return el.animate(keyframes,{duration:ms,easing:'cubic-bezier(.2,.78,.23,1)'})
}
function progressMove(old,v){
 const p=$('#prep .progress i');
 if(old&&p)glideIn(p,[{width:old},{width:p.style.width}],390);
 const b=$('[data-act="mark:'+v+'"]');
 glideIn(b,[{transform:'scale(.86)'},{transform:'scale(1.13)',offset:.56},{transform:'none'}],270)
}
let exiting=null;
function closeSheet(smooth=false){
 if(!D.open)return;
 if(exiting){exiting.cancel();exiting=null}
 if(!smooth||still())return closeNow();
 exiting=glideIn(D,[{opacity:1,transform:'none'},{opacity:0,transform:innerWidth<650?'translateY(24px)':'scale(.98)'}],145);
 exiting.onfinish=()=>{exiting=null;closeNow()}
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-act]');if(!b||still())return;
 const [k,v]=b.dataset.act.split(':');
 const area=b.closest('.segments'),old=area?+area.style.getPropertyValue('--at'):0;
 requestAnimationFrame(()=>{
 if(still())return;
 if(area&&!area.isConnected){
 const next=$('[data-act="'+k+':'+v+'"]')?.closest('.segments');
 if(next&&old!==+v){next.style.setProperty('--at',old);void getComputedStyle(next,'::before').transform;next.style.setProperty('--at',v)}
 }
 const sel={side:'#prep',fday:'#flightrows',lang:'.qshow',topic:'.qshow',rush:'.running, .workbar .rush',cat:'#pricing .pair',term:'.regionRow',answer:'.replycard',replyQ:'.quizOpt.correct',saveOff:'#otherFX',changes:'.sheetbody',handoff:'.memoTop',word:'.sheetbody',quiz:'.sheetbody',words:'#lex'}[k];
 if(sel)glideIn($(sel),[{opacity:.45,transform:'translateY(5px)'},{opacity:1,transform:'none'}]);
 })
},true);
document.addEventListener('keydown',ev=>{if(!ev.target.closest('.unitTabs')||!['ArrowLeft','ArrowRight'].includes(ev.key))return;ev.preventDefault();$$('.unitTabs button')[(unitView+1)%2].click()})


}
window.addEventListener('message',handle);
