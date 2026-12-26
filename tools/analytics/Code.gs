/**
 * @OnlyCurrentDoc
 * Attach to a private, blank Google spreadsheet. Enable Google Analytics
 * Data API (AnalyticsData). This script never publishes a web app or writes cells.
 */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('코리테일').addItem('이용 보고서 열기', 'openReport').addToUi();
}
function openReport() {
  const html = HtmlService.createHtmlOutput(reportHtml_()).setWidth(1150).setHeight(820);
  SpreadsheetApp.getUi().showModalDialog(html, 'KORETAIL · 이용 보고서');
}

function loadReport(days, device) {
  if (![1,7,28,90].includes(days) || !['all','mobile','desktop','tablet'].includes(device)) {
    throw new Error('기간과 기기를 다시 선택해 주세요.');
  }
  if (typeof AnalyticsData === 'undefined') throw new Error('Google Analytics Data API 서비스를 추가해 주세요.');
  const now = Date.now();
  const day = n => Utilities.formatDate(new Date(now-n*86400000),'Asia/Seoul','yyyy-MM-dd');
  const period = {startDate:day(days),endDate:day(1)};
  const previous = {startDate:day(2*days),endDate:day(days+1)};
  const warnings = new Set();
  function query(label, range, dimension, metrics) {
    const req = {
      dateRanges:[range],dimensions:dimension ? [{name:dimension}] : [],
      metrics:metrics.map(name=>({name})),limit:1000,
    };
    if (device!=='all') req.dimensionFilter={filter:{fieldName:'deviceCategory',stringFilter:{matchType:'EXACT',value:device}}};
    const data = AnalyticsData.Properties.runReport(req,'properties/553077650');
    const meta = data.metadata || {};
    if (days===1 && meta.timeZone!=='Asia/Seoul') throw new Error('한국 시간 기준의 일일 자료를 확인할 수 없습니다.');
    if (meta.timeZone && meta.timeZone!=='Asia/Seoul') warnings.add('속성 시간대가 한국과 다릅니다. 날짜와 시간대는 속성 기준입니다.');
    if (meta.subjectToThresholding || meta.dataLossFromOtherRow || (meta.samplingMetadatas||[]).length) {
      warnings.add(label+'에 표본 추출, 기준점 또는 일부 행 묶음이 적용될 수 있습니다.');
    }
    if (data.rowCount>(data.rows||[]).length) warnings.add(label+'의 일부 행만 표시됩니다.');
    return (data.rows||[]).map(row=>{
      const result={};
      if (dimension) result.key=row.dimensionValues[0].value;
      metrics.forEach((key,i)=>{
        const v=row.metricValues[i].value;
        result[key]=v!=null && v!=='' && Number.isFinite(Number(v)) ? Number(v) : null;
      });
      return result;
    });
  }
  const metrics=['totalUsers','activeUsers','newUsers','sessions','screenPageViews','userEngagementDuration','bounceRate'];
  const totals=query('전체',period,null,metrics)[0] || {};
  function optional(label,dim,fields,range=period) {
    try { return query(label,range,dim,fields); }
    catch { warnings.add(label+' 조회에 실패했습니다. 해당 항목은 미확인입니다.'); return []; }
  }
  const prev=optional('직전 기간',null,metrics,previous)[0]||{};
  const returning=optional('재방문','newVsReturning',['totalUsers']).find(r=>r.key==='returning');
  if (returning) totals.returningUsers=returning.totalUsers;
  const result={
    period,previous,device,totals,prev,
    daily:optional('일별 추이','date',['sessions','screenPageViews','totalUsers']),
    landing:optional('첫 화면','landingPage',['sessions','bounceRate']),
    pages:optional('페이지','pagePath',['screenPageViews','totalUsers']),
    channels:optional('유입 경로','sessionDefaultChannelGroup',['sessions']),
    devices:optional('기기','deviceCategory',['sessions']),
    hours:optional('시간대','hour',['screenPageViews']),
    countries:optional('접속 국가','country',['sessions']),
    events:optional('기능과 행동','eventName',['eventCount','totalUsers','eventValue']),
    previousEvents:optional('이전 기능과 행동','eventName',['eventCount','totalUsers','eventValue'],previous),
  };
  return {...result,warnings:[...warnings]};
}
