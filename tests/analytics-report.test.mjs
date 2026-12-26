import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {features,actions} from '../lib/feature-catalog.ts';
import {integrationRows,comparableScreens,usageChecks,panels,uses,shift,other,entry,featureRows,parseEvents,namedRows} from '../tools/analytics/model.mjs';

test('the report covers every time and action event, with unique Korean labels',()=>{
  for(const [labels,keys] of [[panels,features],[uses,actions]]) {
    assert.deepEqual(Object.keys(labels),keys);
    assert.equal(new Set(Object.values(labels)).size,keys.length);
    for(const label of Object.values(labels)) assert.match(label,/[가-힣]/);
  }
});
test('GA4 exports preserve seconds, unique users, missing values and real zeros',()=>{
  const input='\uFEFF# 시작일: 20260101\r\n# 종료일: 2026-01-07\r\n이벤트 이름,이벤트 수,총 사용자 수,이벤트 값\r\n'+
    'kt_open_now,40,22,0\r\nkt_ten_now,10,7,0\r\nkt_time_now,61,19,"1,200.8"\r\n'+
    'kt_open_stores,1,1,0\r\nkt_ten_stores,0,0,0\r\nkt_use_store_search,2,1,0';
  const {events,period}=parseEvents(input);
  assert.deepEqual(period,{startDate:'2026-01-01',endDate:'2026-01-07'});
  const [now,stores]=featureRows(events,[{key:'kt_open_now',eventCount:15}]);
  assert.equal(now.before,15);
  assert.equal(now.users,22);
  assert.equal(now.average,30.02);
  assert.equal(now.retained,.25);
  assert.equal(stores.retained,0);
  assert.equal(stores.average,null);
  assert.equal(namedRows(events,uses,'kt_use_')[0].totalUsers,1);
  const tsv=parseEvents('Event name\tEvent count\nkt_open_now\t2\nkt_ten_now\t3');
  assert.equal(tsv.warnings.length,3);
  assert.equal(featureRows(tsv.events)[0].retained,null);
  assert.equal(featureRows(tsv.events)[0].users,null);
});
test('ambiguous exports are never combined into a misleading total',()=>{
  const header='Event name,Event count,Total users,Event value\n';
  const valid='kt_open_now,4,3,0\n';
  for(const text of [header+valid+valid,header+valid+header+valid,header+'kt_time_now,1.3,2,12',header+'kt_time_now,2,1,"10',header+'kt_time_now,-2,1,0','invalid']) {
    assert.throws(()=>parseEvents(text));
  }
  assert.deepEqual(featureRows(parseEvents(header+'not_a_feature,2,1,0').events),[]);
});
test('private report requests fixed property, adjacent KST dates and device, tolerates one unavailable dimension',()=>{
  const calls=[];
  const context={
    Utilities:{formatDate:(ms,tz,format)=>{
      assert.equal(tz,'Asia/Seoul');
      assert.equal(format,'yyyy-MM-dd');
      return new Date(Number(ms)+9*3600000).toISOString().slice(0,10);
    }},
    AnalyticsData:{Properties:{runReport:(req,prop)=>{
      calls.push({req,prop});
      const dim=req.dimensions[0]?.name;
      if(dim==='hour') throw Error('unavailable');
      return {metadata:{timeZone:'Asia/Seoul',subjectToThresholding:dim==='eventName'},rows:[{
        dimensionValues:[{value:dim==='newVsReturning'?'returning':'kt_open_now'}],
        metricValues:req.metrics.map(({name})=>({value:name==='eventValue'?'0.42':'3'}))
      }]};
    }}},
  };
  context.Date=class extends Date {static now(){return Date.parse('2026-11-30T16:15:00Z')}};
  runInNewContext(readFileSync('tools/analytics/Code.gs','utf8'),context);
  assert.throws(()=>context.loadReport(0,'all'));
  assert.throws(()=>context.loadReport(7,'arbitrary'));
  assert.equal(calls.length,0);
  const data=context.loadReport(7,'mobile');
  assert.equal(data.period.startDate,'2026-11-24');
  assert.equal(data.period.endDate,'2026-11-30');
  assert.equal(data.previous.startDate,'2026-11-17');
  assert.equal(data.previous.endDate,'2026-11-23');
  assert.equal(data.totals.returningUsers,3);
  assert.equal(data.events[0].eventValue,.42);
  assert.equal(data.hours.length,0);
  assert.match(data.warnings.join(' '),/시간대 조회에 실패/);
  assert.match(data.warnings.join(' '),/기준점/);
  const daily=context.loadReport(1,'mobile');
  assert.equal(daily.period.startDate,'2026-11-30');
  assert.equal(daily.period.startDate,daily.period.endDate);
  assert.equal(daily.previous.startDate,'2026-11-29');
  assert.equal(daily.previous.startDate,daily.previous.endDate);
  const original=context.AnalyticsData.Properties.runReport;
  context.AnalyticsData.Properties.runReport=()=>({metadata:{timeZone:'America/New_York'}});
  assert.throws(()=>context.loadReport(1,'all'),/한국 시간/);
  context.AnalyticsData.Properties.runReport=original;
  for(const {req,prop} of calls) {
    assert.equal(prop,'properties/553077650');
    assert.equal(req.dimensionFilter.filter.fieldName,'deviceCategory');
    assert.equal(req.dimensionFilter.filter.stringFilter.value,'mobile');
  }
});

test('airport close report separates repeated openings and GA4 total users',()=>{
 const [row]=featureRows([{key:'kt_open_airport_close',eventCount:5,totalUsers:2}]);
 assert.equal(row.label,'공항 마감 리포트');
 assert.equal(row.users,2);
 assert.equal(row.count,5);
});

test('search outcomes preserve missing and zero, briefing counts stay separate',()=>{
  const period={startDate:'2026-12-26',endDate:'2026-12-26'};
  const rows=[{key:'kt_use_flight_search',eventCount:10,totalUsers:8},{key:'kt_use_flight_match',eventCount:8},{key:'shift_open',eventCount:5,totalUsers:2}];
  const partial=usageChecks(rows,period);
  assert.equal(partial.emptyRate,null);
  assert.equal(partial.visible,undefined);
  assert.match(partial.briefingNote,/동의/);
  const zero={key:'kt_use_flight_empty',eventCount:0};
  assert.equal(usageChecks([...rows,zero],period).emptyRate,0);
  assert.equal(usageChecks([...rows,zero]).emptyRate,null);
  assert.equal(usageChecks([...rows,zero],{...period,startDate:'2026-12-25'}).emptyRate,null);
  assert.equal(usageChecks([...rows.slice(1),zero],period).emptyRate,null);
  assert.equal(usageChecks([...rows,{...zero,eventCount:3}],period).emptyRate,null);
  const full=usageChecks([...rows,{...zero,eventCount:2},{key:'kt_open_briefing',eventCount:3,totalUsers:1}],period);
  assert.equal(full.emptyRate,0.2);
  assert.equal(full.panel.totalUsers,2);
  assert.equal(full.visible.eventCount,3);
  assert.equal(full.visible.totalUsers,1);
});

test('automatic overview and small samples cannot lead the screen comparison',()=>{
  const rows=featureRows([
    {key:'kt_open_overview',eventCount:101,totalUsers:80},
    {key:'kt_open_now',eventCount:30,totalUsers:5},
    {key:'kt_open_arrivals',eventCount:29,totalUsers:11},
    {key:'kt_open_stores',eventCount:99,totalUsers:4},
    {key:'kt_open_history',eventCount:99},
  ]);
  assert.deepEqual(comparableScreens(rows).map(x=>x.id),['now']);
  assert.equal(rows.length,5);
});

test('report keeps T2 evidence separate even when older exports lack the new rows',()=>{
  const rows=integrationRows([
    {key:'kt_use_close_seen',eventCount:80,totalUsers:32},
    {key:'kt_open_airport_close',eventCount:22,totalUsers:11},
    {key:'kt_use_close_t2',eventCount:7,totalUsers:3},
    {key:'kt_use_close_copy',eventCount:5,totalUsers:4},
    {key:'kt_use_t2_error',eventCount:0,totalUsers:0},
  ]);
  assert.deepEqual(rows.slice(0,5).map(x=>[x.users,x.count]),[[32,80],[11,22],[null,null],[3,7],[null,null]]);
  assert.equal(rows.find(x=>x.key==='kt_use_t2_error').count,0);
  assert.equal(rows.find(x=>x.key==='kt_use_t2_copy').count,null);
});

function dailyReader(run,instant='2026-12-25T15:01:00Z') {
  const context={
    Utilities:{formatDate(date,zone,pattern){
      assert.equal(zone,'Asia/Seoul');
      assert.equal(pattern,'yyyy-MM-dd');
      return new Date(date.getTime()+9*3600_000).toISOString().slice(0,10);
    }},
    Date:class extends Date {static now(){return Date.parse(instant)}},
    AnalyticsData:run?{Properties:{runReport:run}}:undefined,
  };
  runInNewContext(readFileSync('tools/analytics/daily-checks.gs','utf8'),context);
  return (day='2026-12-25')=>JSON.parse(JSON.stringify(context.koretailDailyChecks_(day)));
}
const signal=(key,people,count,date='20261225')=>({
  dimensionValues:[{value:date},{value:key}],metricValues:[{value:people},{value:count}],
});
const dailyResponse=(...rows)=>({metadata:{timeZone:'Asia/Seoul'},rows,rowCount:rows.length});

test('daily reader isolates six checks, three closing records and new fields in one KST request',()=>{
  const calls=[];
  const read=dailyReader((req,property)=>{
    calls.push({req,property});
    return dailyResponse(signal('kt_use_close_t2','1','3'),signal('kt_use_close_seen','5','12'),
      signal('kt_use_flight_empty','0','0'),signal('shift_open','2','4'),
      signal('kt_use_t2_ready','1','2'),signal('kt_use_nav_home','4','6'));
  });
  const out=read();
  assert.equal(calls.length,1);
  const {req,property}=calls[0];
  assert.equal(property,'properties/553077650');
  assert.equal(req.dateRanges[0].startDate,'2026-12-25');
  assert.equal(req.dateRanges[0].startDate,req.dateRanges[0].endDate);
  assert.equal(req.dimensions.map(x=>x.name).join(','),'date,eventName');
  assert.equal(req.metrics.map(x=>x.name).join(','),'totalUsers,eventCount');
  const keys=req.dimensionFilter.filter.inListFilter.values;
  assert.equal(keys.length,new Set(keys).size);
  assert.ok(keys.every(k=>k in shift || k in other || k in entry || k.startsWith('kt_use_')&&k.slice(7) in uses || k.startsWith('kt_open_')&&k.slice(8) in panels));
  assert.equal(out.checks.length,6);
  assert.equal(out.closing.length,3);
  assert.deepEqual(out.checks[2],['결과 없음',0,0,'2026-12-25','수신 · 배포 후 일부']);
  assert.equal(out.checks[3][4],'기록 미확인');
  assert.equal(out.checks[4][2],4);
  assert.equal(out.checks[5][1],'—');
  assert.equal(out.closing[0][2],12);
  assert.equal(out.closing[1][1],'—');
  assert.deepEqual(out.closing[2],['T2 통합 변화 직접 선택',1,3,'2026-12-25','수신']);
  assert.equal(out.extra.find(r=>r[0]===uses.t2_ready)[2],2);
  assert.equal(out.extra.find(r=>r[0]===uses.nav_home)[1],4);
  assert.equal(out.extra.find(r=>r[0]===uses.t2_option_seen)[2],'—');
});

test('daily reader never publishes stale, ambiguous, sampled or malformed records',()=>{
  let calls=0;
  const read=dailyReader(()=>{calls++;return dailyResponse()});
  assert.equal(read('2026-12-24').checks[0][4],'날짜 불일치');
  assert.equal(calls,0);
  const row=signal('kt_use_flight_search','1','1');
  for(const [run,status] of [
    [null,'연결 대기'],[()=>{throw Error('private')},'조회 실패'],
    [()=>dailyResponse(),'기록 미확인'],
    [()=>dailyResponse(signal('kt_use_flight_search','1','1','20261224')),'날짜 불일치'],
    [()=>({...dailyResponse(row),metadata:{timeZone:'UTC'}}),'날짜 불일치'],
    [()=>({...dailyResponse(row),rowCount:3}),'집계 보류'],
    [()=>({...dailyResponse(row),metadata:{timeZone:'Asia/Seoul',subjectToThresholding:true}}),'집계 보류'],
    [()=>dailyResponse(row,row),'집계 보류'],
    [()=>dailyResponse(signal('kt_use_flight_search','','2')),'집계 보류'],
    [()=>dailyResponse(signal('kt_use_flight_search','3','2')),'집계 보류'],
  ]){
    const out=dailyReader(run)();
    assert.deepEqual(out.checks[0],['검색 시작','—','—','2026-12-25',status]);
    assert.doesNotMatch(JSON.stringify(out),/private/);
  }
});

test('next day reader distinguishes separate consent records, links, installation and document opens',()=>{
  const read=dailyReader(()=>dailyResponse(
    signal('kt_use_flight_match','6','11','20261226'),signal('shift_copied','1','2','20261226'),
    signal('entry_team_link','6','6','20261226'),signal('kt_use_pwa_open','2','5','20261226'),
  ),'2026-12-26T15:01:00Z');
  const out=read('2026-12-26');
  assert.deepEqual(out.checks[1],['결과 있음',6,11,'2026-12-26','수신']);
  const value=label=>out.extra.find(r=>r[0]===label)[2];
  assert.equal(value(shift.shift_copied),2);
  assert.equal(value(shift.shift_share_target_chosen),'—');
  assert.equal(value(entry.entry_team_link),6);
  assert.equal(value(uses.pwa_open),5);
  assert.equal(value(other.pwa_installed),'—');
});
