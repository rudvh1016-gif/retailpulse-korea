import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {features,actions} from '../lib/feature-catalog.ts';
import {usageChecks,panels,uses,featureRows,parseEvents,namedRows} from '../tools/analytics/model.mjs';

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
      return {metadata:{subjectToThresholding:dim==='eventName'},rows:[{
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
  const rows=[{key:'kt_use_flight_match',eventCount:8},{key:'shift_open',eventCount:5,totalUsers:2}];
  const partial=usageChecks(rows);
  assert.equal(partial.emptyRate,null);
  assert.equal(partial.visible,undefined);
  assert.match(partial.briefingNote,/동의/);
  const zero={key:'kt_use_flight_empty',eventCount:0};
  assert.equal(usageChecks([...rows,zero]).emptyRate,0);
  const full=usageChecks([...rows,{...zero,eventCount:2},{key:'kt_open_briefing',eventCount:3,totalUsers:1}]);
  assert.equal(full.emptyRate,0.2);
  assert.equal(full.panel.totalUsers,2);
  assert.equal(full.visible.eventCount,3);
  assert.equal(full.visible.totalUsers,1);
});
