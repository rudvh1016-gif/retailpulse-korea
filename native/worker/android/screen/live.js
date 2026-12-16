(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const touch = (el, event, listener) => el.addEventListener(event, listener);
  const places = ['ALL','T1', 'CONCOURSE', 'T2'];
  const label = {ALL:'공항 전체',T1:'T1 본관', CONCOURSE:'탑승동', T2:'T2'};
  const section = {briefing:'내 근무 브리핑', work:'인천공항 한눈에', airport:'터미널·대기', countries:'국가·노선', guide:'브리핑·준비'};
  const settingKey = 'koretail-worker-preview-preferences-v1';
  const time = hour => String(hour).padStart(2, '0') + ':00';
  const bandText = hour => time(hour) + '–' + time(hour + 1);
  const number = new Intl.NumberFormat('ko-KR');
  const stamp = new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const clockPattern = /^(?:[01][0-9]|2[0-3]):(?:00|30)$/;
  const dateOf = offset => new Date(Date.now() + (9 + offset * 24) * 3600000).toISOString().slice(0, 10);
  function validShift(s) {
    return s && clockPattern.test(s.open) && (clockPattern.test(s.close) || s.close === '24:00');
  }
  function readJson(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function readSettings() {
    const value = readJson(settingKey);
    if (places.includes(value?.place)) return {place:value.place, shift:validShift(value.shift) ? value.shift : null};
    const old = readJson('koretail-business-v1');
    if (old?.version === 1 && old.place === 'airport' && ['T1','T2'].includes(old.terminal)) {
      return {place:old.terminal, shift:validShift(old.hours) && old.hours.open !== old.hours.close ? old.hours : null};
    }
    return {place:'ALL', shift:null};
  }
  let settings = readSettings();
  let tab, dayOffset = 0, activeDay = dateOf(0), request, loaded = null;
  function persist() {
    try { localStorage.setItem(settingKey, JSON.stringify(settings)); } catch { /* The current session still works. */ }
  }
  const messages = {
    missing:['예보를 아직 확인할 수 없어요','자료가 들어오면 시간대별 예상 출국객을 볼 수 있어요'],
    failed:['예보를 불러오지 못했어요','잠시 후 다시 불러와 주세요'],
    stale:['최근 예보를 확인 중이에요','수집 시각이 오래되었거나 확인되지 않아 가장 많은 시간을 표시하지 않았어요'],
    partial:['일부 시간대 예보가 비어 있어요','선택한 시간대를 모두 비교할 수 있을 때 결과를 보여드려요'],
    short:['비교할 근무시간을 선택해 주세요','같은 날의 완전한 한 시간 구간이 두 개 이상 필요해요'],
    flat:['모든 시간대의 예보가 같아요','시간대별 예상 인원은 공항 현황에서 볼 수 있어요']
  };
  // Validate every zone with the shared source, duplicate and freshness rules.
  byId('checkpoint').before(byId('departures'));
  let expiry;
  function renderWaits(place){
    clearTimeout(expiry);
    const source=loaded?.summary;
    const rows=source?.airport?.congestion;
    const halls=byId('wait-halls');
    const label=byId('wait-line');
    const link=byId('wait-official');
    const scopes=place==='ALL'?['T1','T2']:[place==='CONCOURSE'?'T1':place];
    const times=[], last=[];
    halls.replaceChildren();
    link.hidden=scopes.length!==1;
    for(const scope of scopes) {
      const read=window.KoretailWorkerData.readCheckpoint;
      const overall=read(source,activeDay,scope);
      if(!link.hidden&&overall.url)link.href=overall.url;
      if(overall.observedAt) last.push(Date.parse(overall.observedAt));
      if(loaded?.status==='saved'||overall.status!=='current'||!Array.isArray(rows))continue;
      const zones=scope==='T1'?['1E','1W','2E','2W','3E','3W','4E','4W','5E','5W','6E','6W']:['1A','1B','1C','1D','2A','2B','2C','2D'];
      const order=document.createElement('ol');
      const title=document.createElement('strong');
      title.textContent=scope==='T1'?'제1터미널':'제2터미널';
      order.setAttribute('aria-label',title.textContent+' 출국장 대기 시간');
      for(const zone of zones){
        const congestion=rows.filter(row=>row?.terminal===scope && typeof row.zone==='string' && row.zone.replace(/^DG/,'').replace('_','')===zone);
        const wait=read({...source,airport:{...source.airport,congestion}},activeDay,scope);
        const item=document.createElement('li'),code=document.createElement('span'),duration=document.createElement('b');
        code.textContent=zone;
        if(wait.status==='current'&&wait.minutes>=0){
          times.push(Date.parse(wait.observedAt));
          duration.textContent=wait.minutes===0?'0분 · 운영 확인':wait.minutes+(wait.lowerBound?'+':'')+'분';
          item.toggleAttribute('data-wait-alert',wait.minutes>=45);
          item.title=stamp.format(new Date(wait.observedAt))+' 관측';
        }else{
          duration.textContent='—';
          duration.setAttribute('aria-label','현재 대기 시간 미확인');
        }
        item.append(code,duration);
        order.append(item);
      }
      halls.append(title,order);
    }
    byId('checkpoint').hidden=!place;
    if(!times.length){
      halls.replaceChildren();
      label.textContent=loaded?.status==='error'?'대기 자료를 불러오지 못했어요':!loaded?'대기 자료를 불러오는 중이에요':last.length?'최근 관측 '+stamp.format(new Date(Math.max(...last)))+' · 현재 대기 시간 미확인':activeDay>dateOf(0)?'대기 시간은 당일에 확인할 수 있습니다.':'현재 확인된 대기 시간이 없습니다.';
      return;
    }
    const oldest=Math.min(...times),latest=Math.max(...times);
    label.textContent=stamp.format(new Date(oldest))+(latest===oldest?'':' ~ '+stamp.format(new Date(latest)))+' 관측';
    expiry=setTimeout(()=>renderWaits(settings.place),Math.max(0,oldest+20*60_000-Date.now())+1);
  }
  function render() {
    const {place,shift} = settings;
    const forecast = window.KoretailWorkerData.readForecast(loaded?.summary, activeDay, place, shift);
    const inBriefing = tab === 'briefing';
    byId('shift-briefing').hidden = inBriefing;
    byId('filters').hidden = ['guide','countries'].includes(tab);
    byId('countries-panel').hidden = tab !== 'countries';
    document.documentElement.dataset.place = place || '';
    byId('place-choice').hidden = Boolean(place);
    const passNames = {ALL:'공항 전체',T1:'제1터미널',CONCOURSE:'탑승동',T2:'제2터미널'};
    byId('place-label').textContent = passNames[place] || '';
    byId('edit').dataset.zone = (place || 'ALL').toLowerCase();
    byId('live-day').hidden = byId('filters').hidden;
    byId('day-label').hidden = byId('filters').hidden;
    byId('forecast').hidden = tab !== 'work' && !inBriefing;
    byId('airport').hidden = tab !== 'airport';
    byId('guide').hidden = tab !== 'guide';
    renderWaits(place);
    byId('checkpoint').hidden = inBriefing;
    byId('departures').hidden = inBriefing;
    renderFlights();
    const daily = byId('day-summary');
    daily.replaceChildren();
    const terminal = place==='CONCOURSE'?'T1':place;
    const whole = window.KoretailWorkerData.readForecast(loaded?.summary,activeDay,place,null);
    {
      const add = (label,value) => {
        const item=document.createElement('div'), title=document.createElement('span'), number=document.createElement('strong');
        title.textContent=label; number.textContent=value; item.append(title,number); daily.append(item);
      };
      if (['flat','ready'].includes(whole.status)) add((terminal==='ALL'?'공항 전체':terminal)+' 하루 예상 출국객',number.format(whole.bands.reduce((sum,b)=>sum+b.people,0))+'명');
      const air=loaded?.summary?.airport;
      const schedule = AndroidData.schedule(loaded?.summary,activeDay,place);
      for (const row of schedule.rows) {
        add(row.terminal+(schedule.partial?' 확인된 예정편 · ':' 출발 예정 · ')+stamp.format(new Date(row.retrievedAt))+' 확인',number.format(row.flights)+'편');
      }
      if (schedule.partial || !schedule.rows.length) add('출발 예정편', !loaded?'불러오는 중':loaded.status==='error'?'연결 실패':schedule.rows.length?'일부 자료만 확인':'미확인');
      for (const [days,label] of [[7,'전주 같은 요일'],[28,'4주 전 같은 요일']]) {
        const change=air?.periodComparisons?.[terminal==='ALL'?'all':terminal]?.[days]?.passengers;
        if(Number.isFinite(change?.minPercent) && change.minPercent===change.maxPercent)
          add(label,(change.minPercent>0?'+':change.minPercent<0?'△ ':'')+number.format(Math.round(Math.abs(change.minPercent)))+'%');
      }
    }
    daily.hidden = !daily.childElementCount;
    byId('title').textContent = section[tab];
    byId('edit').hidden = !place;
    byId('shift-hours').textContent = shift ? shift.open + '–' + shift.close : '하루 전체';
    byId('day-label').textContent = activeDay.replaceAll('-', '.');
    for (const e of document.querySelectorAll('[data-tab]')) {
      if (e.dataset.tab === tab) e.setAttribute('aria-current','page'); else e.removeAttribute('aria-current');
    }
    for (const e of document.querySelectorAll('[data-place]')) e.setAttribute('aria-pressed', String(e.dataset.place === place));
    for (const e of document.querySelectorAll('[data-day]')) e.setAttribute('aria-pressed', String(Number(e.dataset.day) === dayOffset));
    const source = place ? (place === 'ALL' ? '공항 전체' : place === 'T2' ? 'T2' : 'T1 본관·탑승동 공통') + ' 출국객 예보' : '';
    const asOf = forecast.asOf ? ' · ' + stamp.format(new Date(forecast.asOf)) + (place==='ALL'?' 먼저 수집한 터미널 기준':' 수집') : '';
    let primary, description, enableRetry = false;
    if (!place) { primary='근무지를 선택해 주세요'; description='선택한 근무지의 예보를 볼 수 있어요'; }
    else if (!loaded) { primary='예보를 불러오는 중이에요'; description=''; }
    else if (loaded.status === 'error') { [primary,description]=messages.failed; enableRetry=true; }
    else if (forecast.status === 'ready') {
      primary = bandText(forecast.peaks[0]);
      const peak = forecast.bands.find(row=>row.hour === forecast.peaks[0]);
      description = number.format(peak.people) + '명 예상';
      if (forecast.peaks.length>1) description += ' · 같은 인원인 시간대 ' + (forecast.peaks.length-1) + '곳 더 있음';
    } else { [primary,description] = messages[forecast.status] || messages.missing; enableRetry = !['short','flat'].includes(forecast.status); }
    const saved = loaded?.status === 'saved' && loaded.savedAt ? '연결 실패 · ' + stamp.format(new Date(loaded.savedAt)) + ' 저장본' : '';
    const sourceLine = source + asOf;
    byId('scope').textContent = place ? (place === 'CONCOURSE' ? '탑승동 · T1 공통' : label[place]) : '인천공항';
    byId('range-note').textContent = shift ? '내 근무시간' : '하루 전체';
    byId('source').textContent = sourceLine;
    byId('metric').textContent = forecast.status === 'ready' ? '예상 출국객이 가장 많은 시간' : '시간대별 예상 출국객';
    byId('peak').textContent = primary;
    byId('peak').classList.toggle('time',forecast.status === 'ready');
    if (forecast.status === 'ready') {
      const [start,end] = primary.split('–');
      if (end) {
        const text = value => Object.assign(document.createElement('span'), {textContent:value});
        const separator = text('–');
        separator.className = 'sr-only';
        const rule = document.createElement('span');
        rule.className = 'ticket-rule';
        rule.setAttribute('aria-hidden','true');
        rule.append(document.createElement('i'),document.createElement('i'));
        byId('peak').replaceChildren(text(start),separator,rule,text(end));
      }
    }
    byId('summary').textContent = description;
    byId('summary').classList.toggle('ready', forecast.status === 'ready');
    byId('state').textContent = saved || (loaded?.refreshing ? '최근 자료를 다시 확인하고 있어요' : '');
    if (saved) daily.prepend(Object.assign(document.createElement('p'), {textContent:saved}));
    byId('retry-airport').hidden = byId('retry').hidden = !enableRetry && !saved;
    const hasBands = forecast.bands.length > 0;
    byId('chart').hidden = !hasBands;
    byId('to-hours').hidden = !hasBands;
    byId('bars').replaceChildren();
    byId('hours').tBodies[0].replaceChildren();
    if (hasBands) {
      const max = Math.max(1,...forecast.bands.map(x=>x.people));
      const plot=byId('bars'), axis=byId('axis');
      const caption = time(forecast.bands[0].hour) + '부터 ' + time(forecast.bands.at(-1).hour+1) + '까지';
      let selected;
      const show = button => {
        for(const bar of plot.children) bar.setAttribute('aria-pressed',String(bar===button));
        axis.textContent=button?.getAttribute('aria-label') || caption;
      };
      show();
      plot.onpointermove=event=>{
        if(event.pointerType!=='mouse'&&!event.buttons)return;
        const rect=plot.getBoundingClientRect();
        const i=Math.max(0,Math.min(plot.children.length-1,Math.floor((event.clientX-rect.left)/rect.width*plot.children.length)));
        if(event.pointerType!=='mouse')selected=plot.children[i];
        if(plot.children[i]?.getAttribute('aria-pressed')!=='true')show(plot.children[i]);
      };
      plot.onpointerleave=event=>{if(event.pointerType==='mouse')show(selected);};
      for (const item of forecast.bands) {
        const bar=document.createElement('i'), isPeak=forecast.peaks.includes(item.hour);
        bar.style.height = (item.people / max * 100)+'%';
        if (isPeak) bar.classList.add('peak');
        const button=document.createElement('button');
        button.type='button';
        button.setAttribute('aria-pressed','false');
        button.setAttribute('aria-label',bandText(item.hour)+' · '+number.format(item.people)+'명');
        button.appendChild(bar);
        button.onclick=()=>{ selected=button; show(button); };
        button.onfocus=()=>show(button);
        button.onkeydown=event=>{
          if(event.key==='Escape'){selected=undefined;show();button.blur();}
          if(event.key==='ArrowLeft')button.previousElementSibling?.focus();
          if(event.key==='ArrowRight')button.nextElementSibling?.focus();
        };
        plot.appendChild(button);
        const row = byId('hours').tBodies[0].insertRow();
        if (isPeak) row.classList.add('max');
        row.insertCell().textContent = bandText(item.hour) + (isPeak ? ' · 최다' : '');
        row.insertCell().textContent = number.format(item.people)+'명';
      }
    }
    byId('hours').hidden = !hasBands;
    byId('table-caption').textContent = [!hasBands ? primary : '', sourceLine, saved].filter(Boolean).join(' · ');
    const url = new URL('/ko/airport','https://koretaildata.com');
    url.searchParams.set('date',activeDay);
    if (place && place!=='ALL') url.searchParams.set('terminal',place === 'CONCOURSE' ? 'T1' : place);
    if (place === 'CONCOURSE') url.searchParams.set('building','CONCOURSE');
    byId('more-airport').href = url.pathname + url.search;
  }
  async function readApi(path, options) {
    if (navigator.onLine === false) throw new Error('Offline');
    const bridge = window.webkit?.messageHandlers?.forecast;
    if (bridge && document.querySelector('meta[name="koretail-native"]')) {
      const json = await bridge.postMessage(path);
      return {ok:true, json:() => JSON.parse(json)};
    }
    return fetch(path,options);
  }
  let routeStatus = 'idle';
  function routeRow(item,index,highest) {
    const row=document.createElement('div'); row.className='route-row route-meter';
    row.style.setProperty('--route-width',(highest>0 ? (100 * item.departures / highest) : 0)+'%');
    for (const [tag,text] of [['span',String(index+1)],['strong',item.label],['span',number.format(item.departures)+'명']]) {
      const el=document.createElement(tag); el.textContent=text; row.append(el);
    }
    return row;
  }
  async function loadRoutes() {
    if(routeStatus!=='idle')return;
    routeStatus='loading';
    byId('route-date').textContent='월 실적을 불러오는 중입니다.';
    try {
      const response=await readApi('/api/live/airport-passenger-stats');
      if(!response.ok)throw Error();
      const result=await response.json(), period=result.current?.ROUTE_COUNTRY_PASSENGERS;
      if(result.status!=='READY'||!period?.rows?.length)throw Error();
      const rows=period.rows.filter(row=>row.aggregate===false && Number.isSafeInteger(row.departures) && row.departures>=0)
          .sort((a,b)=>b.departures-a.departures || a.label.localeCompare(b.label,'ko'));
      if(!rows.length)throw Error();
      const basis=period.month+' · 인천공항 전체 · 노선 기준';
      byId('route-date').textContent=basis;
      byId('route-basis').textContent=basis;
      byId('route-five').replaceChildren(...rows.slice(0,5).map((row,i)=>routeRow(row,i,rows[0].departures)));
      byId('route-full').replaceChildren(...rows.map((row,i)=>routeRow(row,i,rows[0].departures)));
      byId('routes-all').hidden=rows.length<=5;
      routeStatus='ready';
    } catch {
      byId('route-date').textContent='월 실적을 불러올 수 없습니다. 아래에서 국가별 원본 자료를 열 수 있습니다.';
      routeStatus='idle';
    }
  }
  touch(byId('routes-all'),'click',()=>byId('route-sheet').showModal());
  let fxRequest = 0;
  async function showExchange() {
    const seq = ++fxRequest;
    byId('fx').showModal();
    byId('fx-value').textContent = '환율을 불러오는 중입니다.';
    try {
      const res = await readApi('/api/live/duty-free-exchange',{cache:'no-cache'});
      if (!res.ok) throw Error();
      const snapshot = await res.json();
      const group = snapshot.sources?.find(item=>item.vendor==='shilla');
      const row = [group?.observation,...(group?.observations||[])].filter(item=>item?.vendor==='shilla' && item.scope==='INTERNET_SHOP'
        && item.currency==='USD' && item.verified===true && item.sourceUrl==='https://www.shilladfs.com/estore/kr/ko/'
        && item.serviceDateKst===dateOf(0) && Number.isFinite(item.krwPerUnit) && item.krwPerUnit>0
        && Date.parse(item.verifiedAt)<=Date.now() && Date.now()-Date.parse(item.verifiedAt)<86400000)
        .sort((a,b)=>Date.parse(b.verifiedAt)-Date.parse(a.verifiedAt))[0];
      if(seq!==fxRequest)return;
      byId('fx-value').textContent = row ? '1달러 '+number.format(row.krwPerUnit)+'원 · '+stamp.format(new Date(row.verifiedAt))+' 확인'
        : '오늘 확인된 환율이 없습니다.';
      byId('fx-open').textContent = row ? 'USD '+number.format(row.krwPerUnit)+'원' : '면세환율';
    } catch { if(seq===fxRequest)byId('fx-value').textContent='지금 환율을 불러올 수 없습니다.'; }
  }
  touch(byId('fx-open'),'click',showExchange);
  let flightSnapshot, flightRequest;
  function renderFlights() {
    if (!byId('departures').open) return;
    const data = flightSnapshot?.date === activeDay ? flightSnapshot.data : null;
    const rows = AndroidData.departures(data,activeDay,settings.place);
    byId('flight-list').replaceChildren(...(rows || []).map(row => {
      const item = document.createElement('li');
      const time = new Date(Date.parse(row.scheduledAt)+9*3600000).toISOString().slice(11,16);
      item.textContent = [time,row.flightNumber,row.airportCode,row.terminal,row.gate && row.gate+'번 게이트'].filter(Boolean).join(' · ');
      return item;
    }));
    const status = rows ? stamp.format(new Date(data.retrievedAt))+' 확인 · '+
      (rows.length ? '확인된 출발편 '+number.format(rows.length)+'편' : '이 근무지의 확인된 항공편 없음')+
      (data.truncated ? ' · 일부 목록' : '') : '';
    byId('flight-status').textContent = [status, flightRequest ? '조회 중' :
      flightSnapshot?.failed || !rows ? '항공편을 불러오지 못했어요' : ''].filter(Boolean).join(' · ');
  }
  async function loadFlights() {
    flightRequest?.abort();
    const controller = new AbortController(), date = activeDay;
    flightRequest = controller;
    renderFlights();
    try {
      const response = await readApi('/api/live/flights?date='+date,{signal:controller.signal,cache:'no-store'});
      if (!response.ok) throw Error();
      const data = await response.json();
      if (!AndroidData.departures(data,date,'ALL')) throw Error();
      if (!controller.signal.aborted) flightSnapshot = {date,data};
    } catch {
      if (!controller.signal.aborted) flightSnapshot = {date, data:flightSnapshot?.date===date ? flightSnapshot.data : null, failed:true};
    } finally {
      if (flightRequest === controller) { flightRequest = null; renderFlights(); }
    }
  }
  touch(byId('departures'),'toggle',()=>{if(byId('departures').open) loadFlights();});
  touch(byId('flight-retry'),'click',loadFlights);
  async function refresh() {
    if(request) request.abort();
    const controller = new AbortController();
    request = controller;
    const nextDay = dateOf(dayOffset);
    if (activeDay !== nextDay) loaded = null;
    activeDay = nextDay;
    if (loaded) loaded = {...loaded, refreshing:true};
    if (byId('departures').open) loadFlights();
    render();
    if (!settings.place || tab === 'guide') return;
    try {
      const data = await AndroidData.load(activeDay, controller.signal, readApi);
      if (controller !== request) return;
      loaded = data; render();
    } catch {
      if (controller !== request || controller.signal.aborted) return;
      loaded = {status:'error',summary:null,savedAt:null}; render();
    }
  }
  function navigate() {
    const hash = location.hash.slice(1);
    tab = Object.hasOwn(section,hash) ? hash : 'work';
    if (tab==='countries') loadRoutes();
    window.scrollTo(0,0);
    if (activeDay !== dateOf(dayOffset) || (!loaded && settings.place && tab !== 'guide')) refresh(); else render();
  }
  document.querySelectorAll('[data-day]').forEach(el => touch(el,'click',()=>{const next=Number(el.dataset.day);if(next!==dayOffset){dayOffset=next;refresh();}}));
  document.querySelectorAll('[data-place]').forEach(el => touch(el,'click',()=>{
    settings = {...settings,place:el.dataset.place}; persist(); if (!loaded) refresh(); else render();
  }));
  touch(byId('source-info'),'click',()=>byId('method').showModal());
  touch(byId('retry'),'click',refresh);
  touch(byId('retry-airport'),'click',refresh);
  for(let hour=0;hour<24;hour++){
    for(const minute of ['00','30']){
      const value=String(hour).padStart(2,'0')+':'+minute;
      for(const id of ['open','close']) byId(id).add(new Option(value,value));
    }
  }
  byId('close').add(new Option('24:00','24:00'));
  function setDisabled() {byId('open').disabled = byId('close').disabled = byId('all-day').checked;}
  touch(byId('edit'),'click',()=>{
    byId('shift-place').value=settings.place;
    byId('all-day').checked=!settings.shift;byId('open').value=settings.shift?.open||'07:00';
    byId('close').value=settings.shift?.close||'15:00';byId('validation').textContent='';setDisabled();byId('prefs').showModal();
  });
  touch(byId('all-day'),'change',setDisabled);
  touch(byId('cancel'),'click',()=>byId('prefs').close());
  touch(byId('settings'),'submit',event=>{
    event.preventDefault();
    const full = byId('all-day').checked, open=byId('open').value, close=byId('close').value;
    const minutes = s => Number(s.slice(0,2))*60+Number(s.slice(3));
    if (!full && Math.floor(minutes(close)/60)-Math.ceil(minutes(open)/60)<2) {
      byId('validation').textContent='같은 날짜 안에서 한 시간 구간 두 개 이상을 선택해 주세요'; return;
    }
    settings = {...settings,place:byId('shift-place').value,shift:full ? null : {open,close}};persist();byId('prefs').close();render();
  });
  touch(window,'hashchange',navigate);
  touch(window,'offline',()=>{if(tab!=='guide') refresh();});
  touch(window,'online',()=>{if(tab!=='guide') refresh();});
  touch(document,'visibilitychange',()=>{if(!document.hidden){byId('fx-open').textContent='면세환율';if(activeDay!==dateOf(dayOffset)||tab==='work'||tab==='airport'||tab==='briefing') refresh();else render();}});
  if (!document.querySelector('meta[name="koretail-native"]') && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./worker-preview-sw.js', {scope:'./'}).catch(() => {});
  }
  if(document.querySelector('meta[name="koretail-native"]')){
    // Only the bundled shell uses the native transport. Public links open the original site.
    document.addEventListener('click', event=>{
      const link = event.target.closest('a');
      const route = link?.getAttribute('href');
      if(route?.startsWith('/') && !route.startsWith('//')) link.href = new URL(route,'https://koretaildata.com').href;
    },true);
  }
  navigate();
})();
