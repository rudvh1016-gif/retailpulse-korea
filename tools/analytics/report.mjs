import {finite,ratio,usageChecks,comparableScreens,integrationRows,featureRows,namedRows,uses,shift,other,entry,parseEvents} from './model.mjs';
import {formatChangeRate,spokenRateText} from '../../lib/change-rate.ts';

const el=id=>document.getElementById(id);
const esc=text=>String(text??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const num=(n,unit='')=>finite(n)?Math.round(n).toLocaleString('ko-KR')+unit:'—';
const pct=n=>finite(n)?num(n*100,'%'):'—';
const duration=n=>{
  if (!finite(n)) return '—';
  if (n>0&&n<1) return '1초 미만';
  const seconds=Math.round(n);
  return (seconds>=3600?Math.floor(seconds/3600)+'시간 ':'')+
    (seconds>=60?Math.floor(seconds%3600/60)+'분 ':'')+seconds%60+'초';
};
const by=field=>(a,b)=>(b[field]??-1)-(a[field]??-1);
const span=period=>period?esc(period.startDate)+' – '+esc(period.endDate):'기간 미확인';
function change(n,prior) {
  if (!finite(n)||!finite(prior)||!prior) return '—';
  const delta=(n-prior)/prior*100;
  const text=formatChangeRate(delta);
  return '<span class="'+(delta<0?'down':'em')+'">'+esc(spokenRateText(text,'ko'))+'</span>';
}
const empty=text=>'<p class="empty">'+esc(text)+'</p>';
const note=text=>'<p class="note">'+esc(text)+'</p>';
const panel=(title,body,detail='')=>'<article><h2>'+esc(title)+'</h2>'+(detail?note(detail):'')+body+'</article>';
const pair=(a,b)=>'<div class="grid">'+a+b+'</div>';
const card=(title,value,explanation)=>'<div class="card"><h3>'+esc(title)+'</h3><b>'+value+'</b><small>'+explanation+'</small></div>';
const list=items=>'<ul class="list">'+items.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul>';
const table=(titles,rows)=>'<div class="table" tabindex="0" role="region" aria-label="'+esc(titles[0])+' 표"><table><thead><tr>'+
  titles.map(t=>'<th scope="col">'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+
  rows.map(row=>'<tr><th scope="row">'+esc(row[0])+'</th>'+row.slice(1).map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const language={ko:'한국어',en:'영어',zh:'중국어',ja:'일본어'};
const routes={'':'공항 한눈에','airport-glance':'공항 한눈에 · 별도 경로',airport:'공항현황',
  'airport-countries':'국가별 흐름','airport-prepare':'미리 준비','airport-news':'관세·면세 소식',
  'travel-records':'여행 기록',more:'더보기',about:'서비스 소개',business:'매장 준비',
  'airport-guides/departure-wait':'출국장 대기 안내','airport-guides/monthly-passengers':'월별 여객 안내'};
function pathLabel(key) {
  if (key==='other') return '다른 화면';
  if (key==='/') return '기본 주소';
  const [,lang,...rest]=key.split('/');
  const route=rest.join('/').replace(/\/$/,'');
  return Object.hasOwn(language,lang)&&Object.hasOwn(routes,route)?routes[route]+' · '+language[lang]:'기타 또는 미확인 경로';
}
const channels={Direct:'직접 또는 출처 미확인','Organic Search':'검색 결과','Paid Search':'검색 광고',
  'Organic Social':'소셜 미디어','Paid Social':'소셜 광고',Referral:'외부 사이트',Unassigned:'분류되지 않음',
  Email:'이메일',Display:'디스플레이 광고','Organic Video':'동영상'};
const devices={desktop:'컴퓨터',mobile:'모바일',tablet:'태블릿','smart tv':'스마트 TV',all:'모든 기기'};
const countries={ 'South Korea':'대한민국',Japan:'일본',China:'중국','United States':'미국',Taiwan:'대만',
  Singapore:'싱가포르','Hong Kong':'홍콩',Vietnam:'베트남',Thailand:'태국',Canada:'캐나다','(not set)':'미확인'};
function bars(rows=[],metric='sessions',label=key=>key,total) {
  const sorted=rows.filter(r=>finite(r[metric])).sort(by(metric)).slice(0,8);
  if (!sorted.length) return empty('이 기간에 확인된 자료가 없습니다.');
  const scale=total || sorted[0][metric] || 1;
  return sorted.map(r=>{
    const value=r[metric];
    return '<div class="bar"><div class="row"><span>'+esc(label(r.key))+'</span><strong>'+num(value,'회')+
      (total?' · '+pct(ratio(value,total)):'')+'</strong></div><div class="track"><i style="width:'+Math.min(100,value/scale*100)+'%"></i></div></div>';
  }).join('');
}
const archive=window.archives || [];
const live=!!window.google?.script?.run;
let data={},page=0,kind='empty',sort='users',search='',trend='sessions';
function trendView() {
  const rows=[...data.daily].sort((a,b)=>a.key.localeCompare(b.key));
  const metrics={sessions:'방문',screenPageViews:'조회',totalUsers:'사용자'};
  const peak=[...rows].sort(by(trend))[0];
  const date=key=>key.slice(4,6)+'.'+key.slice(6);
  const max=peak[trend]||1;
  const value=r=>num(r[trend],trend==='totalUsers'?'명':'회');
  const hint=r=>date(r.key)+' · '+value(r);
  const graph='<div class="graph">'+rows.map(r=>'<div tabindex="0" aria-label="'+esc(hint(r))+'" title="'+esc(hint(r))+
    '" style="height:'+(finite(r[trend])?r[trend]*100/max:0)+'%"></div>').join('')+'</div>';
  return '<article><div class="row"><h2>날짜별 변화</h2><select aria-label="추이 지표" id="trend">'+
    Object.entries(metrics).map(([key,label])=>'<option value="'+key+'" '+(trend===key?'selected':'')+'>'+label+'</option>').join('')+
    '</select></div>'+graph+'<div class="legend"><span>'+esc(date(rows[0].key))+'</span><b id="point">가장 많았던 날 '+esc(hint(peak))+'</b><span>'+esc(date(rows.at(-1).key))+'</span></div>'+
    '<details><summary>일별 수치를 표로 보기</summary>'+note('GA4가 반환한 날짜만 표시합니다. 일별 사용자를 더하면 같은 사람이 중복됩니다.')+
    table(['날짜','방문','조회','사용자'],rows.map(r=>[date(r.key),num(r.sessions),num(r.screenPageViews),num(r.totalUsers)]))+'</details></article>';
}
function highlights() {
  const {landing=[],breakdown,totals:t={},prev:p={},daily=[],events=[],hours=[]}=data;
  const top=[...landing].sort(by('sessions'))[0];
  const rows=comparableScreens(featureRows(events));
  const leader=rows.filter(r=>finite(r.users)).sort(by('users'))[0];
  const long=rows.filter(r=>finite(r.average)&&r.count>=30).sort(by('average'))[0];
  const hour=[...hours].sort(by('screenPageViews'))[0];
  const items=[];
  if (top && t.sessions) items.push('방문 '+num(t.sessions,'회')+' 중 '+num(top.sessions,'회')+'('+pct(top.sessions/t.sessions)+')는 '+pathLabel(top.key)+' 화면에서 시작했습니다.');
  if (breakdown) items.push('공항현황으로 들어온 '+num(breakdown.sessions,'회')+' 가운데 '+num(breakdown.mobile,'회')+'('+pct(ratio(breakdown.mobile,breakdown.sessions))+')가 모바일입니다. 휴대폰 첫 화면에서 브리핑 바로가기가 눈에 띄는지 먼저 확인하세요.');
  if ([t.activeUsers,p.activeUsers,t.screenPageViews,p.screenPageViews].every(finite) && t.activeUsers<p.activeUsers && t.screenPageViews>p.screenPageViews) items.push('활성 사용자는 줄었지만 조회수는 늘었습니다. 한 사람의 반복 조회나 운영 점검이 포함됐을 수 있습니다.');
  const prep=events.find(r=>r.key==='business_prep_viewed');
  if (kind==='archive' && prep) items.push('기존 매장 준비 화면은 '+num(prep.totalUsers,'명')+'이 '+num(prep.eventCount,'회')+' 확인했습니다. 홈의 근무 브리핑과는 별개입니다.');
  if (leader) items.push('기본 화면을 제외하고 30회 이상, 5명 이상이 연 화면 중 이용자가 가장 많은 곳은 '+leader.label+'입니다. '+num(leader.users,'명')+'이 '+num(leader.count,'회')+' 열었습니다.');
  if (long) items.push('30회 이상 열린 기능 중 평균 표시 시간이 가장 긴 화면은 '+long.label+'입니다. 한 번 열 때 평균 '+duration(long.average)+'입니다.');
  if (hour) items.push('조회가 가장 많았던 시간은 '+hour.key+'시부터 1시간입니다. 공항 이용객 수와는 별개입니다.');
  const metrics=[['sessions','방문 횟수','회','다시 방문하면 추가 집계'],['totalUsers','전체 사용자','명','해당 기간의 GA4 사용자'],
    ['activeUsers','활성 사용자','명','GA4 참여 기준 충족'],['returningUsers','재방문 사용자','명','이전 방문 기록이 있는 사용자'],
    ['newUsers','신규 사용자','명','처음 방문한 사용자'],['screenPageViews','페이지 조회','회','같은 화면 반복 포함']];
  const cards=metrics.filter(([key])=>finite(t[key])).map(([key,label,unit,tip])=>card(label,num(t[key],unit),
    finite(p[key])?'직전 '+num(p[key],unit)+' · '+change(t[key],p[key]):tip));
  if (finite(t.userEngagementDuration)&&t.sessions) cards.push(card('방문당 참여 시간',duration(t.userEngagementDuration/t.sessions),'GA4 참여 시간 ÷ 방문 횟수'));
  const depth=ratio(t.screenPageViews,t.sessions), priorDepth=ratio(p.screenPageViews,p.sessions);
  if (finite(depth)) cards.push(card('방문당 조회수',depth.toFixed(2)+'회',
    finite(priorDepth)?'직전 '+priorDepth.toFixed(2)+'회 · 같은 화면 재조회 포함':'같은 화면 재조회 포함'));
  if (finite(t.bounceRate)) cards.push(card('이탈률',pct(t.bounceRate),'GA4 참여 기준에 못 미친 방문'));
  let html=cards.length?'<div class="cards">'+cards.join('')+'</div>':'';
  if (kind==='csv') html+=note('이벤트 파일에는 전체 방문과 중복을 뺀 전체 사용자가 없습니다. 기능과 행동별 집계를 확인하세요.');
  const insights=panel('무엇을 먼저 보면 좋을까요?',items.length?list(items):empty('확인된 수치가 충분하지 않아 해석을 보류했습니다.'));
  if (landing.length) html+=pair(panel('어디에서 시작했나요?',bars(landing,'sessions',pathLabel,t.sessions),'첫 화면 기준 · 전체 방문 중 비중'),insights);
  else if (items.length) html+=insights;
  if (daily.length) html+=trendView();
  html+=integrationPanel(events);
  if (rows.length) html+=panel('기본 화면 외 열기 · 30회 이상, 5명 이상',bars(rows.map(r=>({key:r.label,count:r.count})),'count'),'‘기능별 이용’에서 사용 시간과 10초 이상 본 비율을 확인하세요.');
  if (!rows.length && kind==='archive') html+=panel('이 기간에 알 수 없는 것',note('기존 기록에는 기능별 표시 시간이 없습니다. 홈 방문 수만으로 근무 브리핑을 연 횟수나 머문 시간을 추정할 수 없습니다.'));
  if (kind==='empty') html=empty('GA4의 이벤트 CSV를 열어 주세요. ‘보는 법’에서 내보내는 방법을 확인할 수 있습니다.');
  if (kind==='live'&&!cards.length) html+=empty('이 기간과 기기에 해당하는 전체 통계가 없습니다. 다른 조건을 선택해 보세요.');
  return html;
}
function integrationPanel(events) {
  const rows=integrationRows(events);
  const pick=rows.find(r=>r.key==='kt_use_close_t2');
  return panel('대한항공·아시아나 통합 변화',table(['확인한 단계','이용자','횟수'],
    rows.map(r=>[r.label,num(r.users,'명'),num(r.count,'회')]))+
    note(!finite(pick.count)||!finite(pick.users)?'직접 선택 기록 미확인':
      pick.count<30||pick.users<5?'아직 더 지켜봐요.':'직접 선택과 실제 표시를 따로 확인하세요.'),
    '마감 카드와 그 안의 선택지는 따로 봅니다. 같은 사람이 여러 행에 포함될 수 있어 합산하거나 전환율을 계산하지 않습니다. 표시는 정독을 뜻하지 않아요.');
}
function featureTable() {
  const rows=featureRows(data.events,data.previousEvents).filter(r=>r.label.includes(search)).sort(by(sort));
  if (!rows.length) return empty(search?'해당 기능을 찾지 못했습니다.':'기능별 새 측정값이 없습니다. 개편 이후의 이벤트가 수집되면 이 표에 표시됩니다.');
  const overview=rows.find(r=>r.id==='overview');
  const home=overview?note('공항 한눈에 · 자동 표시 포함 '+num(overview.users,'명')+' / '+num(overview.count,'회')+
    ' · 한 번에 평균 '+duration(overview.average)+' · 10초 이상 '+num(overview.ten,'회')+' ('+pct(overview.retained)+') · 누적 '+duration(overview.seconds)):'';
  const screens=rows.filter(r=>r.id!=='overview');
  if (!screens.length) return home;
  return home+table(['기능','이용자','열기','한 번에 평균','10초 이상','10초 이상 비율','누적 시간','직전 대비 열기'],
    screens.map(r=>[r.label,num(r.users,'명'),num(r.count,'회'),duration(r.average),num(r.ten,'회'),pct(r.retained),duration(r.seconds),change(r.count,r.before)]));
}
function featurePage() {
  const all=featureRows(data.events,data.previousEvents);
  const leader=comparableScreens(all).sort(by('count'))[0];
  return (leader?'<div class="msg"><b>'+esc(leader.label)+' · '+num(leader.count,'회')+' 열림</b>기본 화면 외 30회 이상, 5명 이상인 화면 중 열기가 가장 많아요.</div>':'')+
  '<article><div class="row"><h2>기능별 이용과 머문 시간</h2><div class="controls"><input type="search" aria-label="기능 찾기" id="find" placeholder="기능 찾기" value="'+esc(search)+'"><select aria-label="정렬" id="sort">'+
  Object.entries({users:'이용자 많은 순',count:'많이 연 순',average:'평균 시간 긴 순',retained:'10초 이상 비율순',seconds:'누적 시간 긴 순'}).map(([k,v])=>'<option value="'+k+'" '+(sort===k?'selected':'')+'>'+v+'</option>').join('')+
  '</select></div></div><div id="featureRows">'+featureTable()+'</div>'+
  note('사용자가 보고 있는 탭에서 선택된 화면이 보인 시간입니다. 근무 브리핑은 추가 동의자만 포함합니다. 짧게 본 이유나 실제로 읽었는지는 알 수 없습니다.')+
  '<details><summary>시간과 비율 계산법</summary>'+list([
    '한 번에 평균은 전송된 표시 시간의 합을 열린 횟수로 나눈 값입니다. 창의 초점이 사라지거나 대화상자가 열린 동안은 멈추며 마지막 조작 후 최대 60초까지만 셉니다.',
    '한 번 열어 둔 동안 누적 10초를 채운 횟수를 열기 횟수로 나눕니다. 기간 경계나 누락 때문에 분자가 더 크면 비율을 숨깁니다.',
    '화면을 닫거나 바꿀 때 마지막 기록이 유실되면 시간이 짧게 나올 수 있습니다. 행별 이용자를 합산하지 마세요.',
    '직전 기간 값이 없거나 0이면 증감률은 계산하지 않습니다. 표시 비율은 반올림합니다.'
  ])+'</details></article>';
}
function actionPanel(title,names,prefix,detail) {
  const rows=namedRows(data.events,names,prefix);
  const prior=new Map((data.previousEvents||[]).map(r=>[r.key,r.eventCount]));
  if (prefix) rows.sort(by('eventCount'));
  return panel(title,rows.length?table(['행동','이용자','횟수','직전 대비 횟수'],rows.map(r=>[r.label,num(r.totalUsers,'명'),num(r.eventCount,'회'),change(r.eventCount,prior.get(r.key))])):
    empty('이 항목은 아직 확인된 기록이 없습니다.'),detail);
}
function actionPage() {
  const lookup=key=>data.events?.find(r=>r.key===key)?.eventCount;
  const saved=lookup('shift_saved'),failed=lookup('shift_save_failed');
  const totals=[saved,failed].every(finite)?saved+failed:null;
  const share=['shift_share_target_chosen','shift_share_cancelled','shift_share_failed'].map(lookup);
  const attempts=share.every(finite)?share.reduce((x,y)=>x+y,0):null;
  let html=actionPanel('기본 진입과 직접 선택',Object.fromEntries(Object.entries(uses).filter(([k])=>k==='home_default'||k.startsWith('nav_'))),'kt_use_',
    '기본 진입은 첫 표시, 직접 선택은 메뉴를 바꾼 동작입니다. 화면 열기에서 둘을 빼거나 더하지 마세요.');
  html+=integrationPanel(data.events);
  html+=actionPanel('그 밖의 이용 기록',Object.fromEntries(Object.entries(uses).filter(([k])=>!k.startsWith('nav_')&&!k.startsWith('t2_')&&!['home_default','close_t2','close_seen'].includes(k))),'kt_use_','검색 시작은 빈 칸에 처음 입력했을 때만 집계합니다. 검색어, 날짜, 국가 이름은 보내지 않습니다.');
  const checks=usageChecks(data.events,data.period);
  html+=panel('항공편 검색 결과',note('엔터를 누르거나 입력창을 벗어날 때 한 번 확인합니다. 목록에 일치하는 항공편이 있어도 원하는 편을 찾았는지는 알 수 없습니다.')+
    note('결과를 구분한 검색 '+num(checks.classified,'회')+' · 결과 없음 비율 '+pct(checks.emptyRate))+
    note(checks.resultNote));
  html+=panel('내 근무 브리핑 집계 확인',table(['별도 동의자만 집계','이용자','횟수'],[
    ['브리핑 열기',num(checks.panel?.totalUsers,'명'),num(checks.panel?.eventCount,'회')],
    ['화면이 가려지지 않고 활성화된 열기',num(checks.visible?.totalUsers,'명'),num(checks.visible?.eventCount,'회')],
  ]),checks.briefingNote);
  html+='<div class="cards">'+card('결과 3초 노출',num(lookup('shift_visible_3s'),'회'),'결과가 절반 이상 보인 경우')+
    card('저장 성공률',pct(ratio(saved,totals)),'저장 성공과 실패 횟수 기준')+
    card('공유 대상 선택률',pct(ratio(share[0],attempts)),'선택·취소·실패 합계 기준')+
    card('브리핑 복사',num(lookup('shift_copied'),'회'),'복사가 성공한 횟수')+'</div>';
  html+=actionPanel('근무 브리핑에서 어떤 일이 있었나요?',shift,'','추가 동의자만 포함합니다. 열기와 결과 노출은 서로 다른 집계입니다. 같은 방문에서 순서대로 진행한 비율은 이 표만으로 계산할 수 없습니다.');
  html+=note('공유 대상 선택은 수신 완료를 뜻하지 않습니다. 성공·취소·실패 중 필요한 집계가 없으면 비율은 미확인으로 둡니다.');
  html+=actionPanel('기존 매장 준비와 개인 설정',other,'','과거 매장 준비 기록은 홈 근무 브리핑과 구분합니다.');
  return html;
}
function audiencePage() {
  const b=data.breakdown;
  const t=data.totals||{};
  return (b?panel('공항현황에서 시작한 방문',bars([{key:'모바일',sessions:b.mobile},{key:'그 외',sessions:b.sessions-b.mobile}],'sessions',key=>key,b.sessions),'전체 사이트와 구분한 첫 화면 기준 기기 분포입니다.'):'')+
    (data.landing?.length?panel('첫 화면별 방문과 이탈',table(['첫 화면','방문','이탈률'],[...data.landing].sort(by('sessions')).slice(0,15).map(r=>[pathLabel(r.key),num(r.sessions,'회'),pct(r.bounceRate)])),
      '이탈률은 GA4 참여 기준에 미달한 방문의 비율입니다. 어느 버튼에서 떠났는지는 알 수 없습니다.'):'')+
    (data.pages?.length?panel('페이지별 조회와 사용자',table(['페이지 · 사이트 언어','조회','사용자'],[...data.pages].filter(r=>r.screenPageViews>0).sort(by('screenPageViews')).slice(0,20).map(r=>[pathLabel(r.key),num(r.screenPageViews,'회'),num(r.totalUsers,'명')])), '조회수 상위 20개 경로 · 페이지 안에서 탭을 바꾼 횟수는 기능별 이용에서 확인하세요.'):'')+
    pair(panel('어떤 기기로 왔나요?',bars(data.devices,'sessions',k=>devices[k]||'기타',t.sessions),'방문 횟수 기준'),
      panel('어디서 들어왔나요?',bars(data.channels,'sessions',k=>channels[k]||k,t.sessions),'직접 유입에는 출처를 알 수 없는 방문이 포함됩니다.'))+
    pair(panel('어느 시간대에 많이 봤나요?',bars(data.hours,'screenPageViews',k=>k+'시~'),'GA4 속성 시간 기준 · 조회수 상위 8개 시간대'),
      panel('어느 나라에서 접속했나요?',bars(data.countries,'sessions',k=>countries[k]||k,t.sessions),'접속 위치 기준 상위 8개 국가입니다. 국적은 알 수 없습니다.'))+
    actionPanel('추가 동의자가 들어온 경로',entry,'','링크에 표시된 배포 경로 또는 검색 출처입니다. 실제 메신저를 보장하지 않으며 방문 횟수와 다를 수 있습니다.');
}

const tabs=['한눈에','기능별 이용','행동·브리핑','유입·기기'];
const views=[highlights,featurePage,actionPage,audiencePage];
function render() {
  el('nav').innerHTML=tabs.map((title,i)=>'<button aria-pressed="'+(page===i)+'">'+title+'</button>').join('');
  [...el('nav').children].forEach((button,i)=>button.onclick=()=>{
    page=i; render(); el('nav').children[i].focus({preventScroll:true});
  });
  el('source').textContent=({archive:'GA4 · 과거 집계 자료',live:'GA4 · 직접 조회',csv:'GA4 · 불러온 CSV',empty:'GA4 · 파일 분석'})[kind];
  el('period').textContent=kind==='empty'?'':span(data.period)+(data.previous?'   /   비교 '+span(data.previous):'')+
    (kind==='live'?' · '+devices[data.device]+' · 어제까지, 최근 수치는 변동 가능':'');
  el('credit').textContent=data.credit||'';
  el('notice').textContent=(data.warnings||[]).join(' ');
  el('report').innerHTML=views[page]();
  if (el('sort')) {
    el('sort').onchange=e=>{sort=e.target.value;el('featureRows').innerHTML=featureTable();};
    el('find').oninput=e=>{search=e.target.value.trim();el('featureRows').innerHTML=featureTable();};
  }
  if (el('trend')) {
    el('trend').onchange=e=>{trend=e.target.value;render();el('trend').focus({preventScroll:true});};
    for (const bar of document.querySelectorAll('.graph div')) {
      bar.onfocus=bar.onmouseenter=()=>{el('point').textContent=bar.title;};
    }
  }
}
function show(result,source) {
  data=result;kind=source;search='';
  el('error').textContent='';
  if(source!=='live') page=source==='csv'?(featureRows(result.events).length?1:2):0;
  render();
}
function busy(value) {
  for(const id of ['days','device','import','refresh']) el(id).disabled=value;
  el('refresh').textContent=value?'조회 중…':'새로 조회';
}
function reload() {
  busy(true);
  el('error').textContent='';
  window.google.script.run.withSuccessHandler(result=>{
    busy(false);
    show(result,'live');
  }).withFailureHandler(()=>{
    busy(false);
    el('error').textContent='조회하지 못했습니다. Google Analytics Data API 서비스와 코리테일 속성 조회 권한을 확인해 주세요. 기존 화면은 갱신되지 않았습니다.';
  }).loadReport(Number(el('days').value),el('device').value);
}
el('help').onclick=()=>el('guide').showModal();
el('close').onclick=()=>el('guide').close();
el('print').onclick=()=>window.print();
el('import').onclick=()=>el('file').click();
el('file').onchange=async e=>{
  const file=e.target.files[0];
  if (!file) return;
  try {
    if (file.size>5*1024*1024) throw Error('5MB 이하의 이벤트 집계 파일을 사용해 주세요.');
    const next=parseEvents(await file.text());
    if (archive.length) el('archive').value='';
    show(next,'csv');
  } catch(err) { el('error').textContent=err.message+' 기존 보고서는 그대로 유지했습니다.'; }
  e.target.value='';
};
if (live) {
  for (const id of ['days','device','refresh']) el(id).hidden=false;
  el('days').onchange=el('device').onchange=el('refresh').onclick=reload;
  el('report').innerHTML=empty('코리테일 GA4에서 집계를 가져오고 있습니다.');
  reload();
} else if (archive.length) {
  el('archive').hidden=false;
  el('archive').innerHTML=archive.map((a,i)=>'<option value="'+i+'">'+esc(a.label)+'</option>').join('')+'<option value="" disabled>CSV 보고서</option>';
  el('archive').onchange=e=>show(archive[Number(e.target.value)],'archive');
  show(archive[0],'archive');
} else show({},'empty');
