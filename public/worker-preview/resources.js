/* Dated operational references share the same editorial records as the design
   preview. Their published period is independent of the user's shift date. */
(function () {
  'use strict';
  const groups = [
    ['airport-resources','항공편·여객·시설',[
      ['departures','출국객·환승객','/ko/airport'],['arrivals','입국 여객 예보','/ko/airport?section=arrivals'],
      ['queues','출국장 대기','/ko/airport'],['flights','출발 항공편','/ko/airport?section=flights'],
      ['facilities','공항 시설·택스리펀','/ko/airport?section=mystore']]],
    ['airport-resources','터미널·노선 비교',[
      ['gates','구역·게이트','/ko/airport'],['windows','시간대별 집중','/ko?insight=rhythm'],
      ['terminalTrend','주말·터미널 변화','/ko?insight=terminal'],
      
      ]],
    ['country-resources','목적지별 출발편과 월 실적',[['routes','목적지별 출발편','/ko/airport-countries?mode=flights'],['monthly','월별 여객 실적','/ko/airport?section=history']]],
    ['country-resources','국가별 일정·쇼핑',[
      ['calendar','국가별 공휴일','/ko/airport-prepare'],['shopping','외국인 구매 품목·쇼핑 장소','/shopping-report/']]],
    ['guide-resources','응대·매장 운영',[
      ['allowance','도착국 반입 한도','/ko/airport-prepare#arrival-allowances'],
      ['exchange','면세환율과 최근 7일','/ko'],['stores','매장 운영 브리핑','/ko/business?place=airport&terminal=T1'],
      ['news','관세·면세 공식 소식','/ko/airport-news']]],
    ['guide-resources','공지·개인 기능',[
      ['notices','운영 공지','/ko/more'],['about','이용 방법과 자료 출처','/ko/about'],['more','자료 연결 상태와 설정','/ko/more'],
      ['records','여행 기록 · 백업과 복원','/ko/travel-records']]]
  ];
  function node(tag, text) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  }
  function link(label, raw) {
    try {
      const url = new URL(raw, 'https://koretaildata.com');
      if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.origin === location.origin)) || url.username || url.password) return null;
      const a = node('a',label + ' ↗');
      a.href = url.href;
      return a;
    } catch { return null; }
  }
  for (const [target, name, topics] of groups) {
    const panel = node('details'), list=node('div');
    panel.className='resources';
    panel.appendChild(node('summary',name));
    for (const [key,title,href] of topics) {
      const report = window.KORETAIL_OPERATIONS?.items?.[key], detail=node('details');
      detail.className='reference';
      detail.appendChild(node('summary', title));
      if (report?.period && report?.answer) {
        const captured=window.KORETAIL_OPERATIONS.snapshotDate;
        const period=node('p',(captured ? captured+' 확인 자료 · ' : '확인 자료 · ')+report.period);
        period.className='period'; detail.append(period,node('p',report.answer));
        if (Array.isArray(report.rows)&&report.rows.length) {
          const dl=node('dl');
          for(const row of report.rows){
            if(row?.label==null || row?.value==null) continue;
            dl.append(node('dt',String(row.label)),node('dd',String(row.value)));
          }
          detail.appendChild(dl);
        }
        if (report.note) {const note=node('p',report.note);note.className='period';detail.appendChild(note);}
      }
      const refs=Array.isArray(report?.links)?report.links:[];
      if (!refs.length || ['arrivals','flights'].includes(key)) {
        const a=link(key === 'arrivals' ? '입국 탭에서 확인' : key === 'flights' ? '항공편 탭에서 조회' : '코리테일에서 확인',href);
        if(a) detail.appendChild(a);
      }
      for(const ref of refs){if(ref?.label&&ref?.url){const a=link(ref.label,ref.url);if(a)detail.appendChild(a);}}
      list.appendChild(detail);
    }
    panel.appendChild(list);document.getElementById(target).appendChild(panel);
  }
})();
