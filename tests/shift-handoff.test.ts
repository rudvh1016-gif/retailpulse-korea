import test from 'node:test';
import assert from 'node:assert/strict';
import {shareText} from '../lib/prep-share';
import {handoffDocument, resolveShiftView, shiftReportSections} from '../lib/shift-handoff';
import type {BusinessPreferences} from '../lib/business-preferences';
const saved:BusinessPreferences={version:1,place:'airport',terminal:'T1',side:'EAST',hours:{open:'06:30',close:'17:30'}};
test('T2 entry with no saved shift, and unselected terminal for the first hour',()=>{
 const first=resolveShiftView(saved,false,'T2',false);
 assert.equal(first.terminal,'T2');assert.equal(first.preferences.terminal,'T2');
 assert.equal(first.preferences.hours,null);assert.equal(first.preferences.side,null);
 assert.equal(resolveShiftView(saved,false,'all',false).terminal,'all');
});
test('visiting T2 does not silently move or reassign a saved T1 zone',()=>{
 const original=JSON.stringify(saved);
 const own=resolveShiftView(saved,true,'T2',false);
 assert.equal(own.conflict,true);assert.equal(own.terminal,'T1');
 const temporary=resolveShiftView(saved,true,'T2',true);
 assert.equal(temporary.terminal,'T2');assert.equal(temporary.preferences.side,null);
 assert.deepEqual(temporary.preferences.hours,saved.hours);assert.equal(JSON.stringify(saved),original);
 assert.equal(resolveShiftView(saved,true,'all',true).temporary,false);
 assert.equal(resolveShiftView(saved,true,'T1',true).temporary,false);
});
const day='2026-12-15',at=(hour:number)=>day+'T'+hour+':00:00+09:00';
const current={startAt:at(18),endAt:at(19),total:23,area:9};
const next={startAt:at(19),endAt:at(20),total:16,area:9};
const windowData={day,terminal:'T2' as const,side:'EAST' as const,current,next,retrievedAt:at(17),checkedAt:at(18)};
test('short handoff keeps each window with its own counts and one action',()=>{
 const message=shareText(handoffDocument(day,'T2',at(17),windowData));
 assert.equal(message,[
  '[2026/12/15 T2 출발 예정]',
  '18:00–19:00  23편 (동편·중앙 9편)',
  '19:00–20:00  16편 (동편·중앙 9편)',
  '','교대 전 변경된 탑승구가 있는지 확인해 주세요.','',
  '인천국제공항공사 운항자료 수집','2026년 12월 15일 17:00 KST','최종 확인','2026년 12월 15일 18:00 KST',
 ].join('\n'));
 assert.doesNotMatch(message,/06:30|17:30|증가|매장명|근무시간|https?:|terminal=|side=|industry=|memo=/);
});
test('short handoff distinguishes unknown areas, prior dates and genuine zeroes',()=>{
 const source='2026-12-14T23:00:00+09:00';
 const message=shareText(handoffDocument(day,'T1',null,{...windowData,terminal:'T1',side:'WEST',
  retrievedAt:source,checkedAt:source,current:{...current,area:null},next:{...next,area:0}}));
 assert.match(message,/T1 \(탑승동 포함\) 출발 예정/);
 assert.match(message,/23편\n19:00–20:00  16편 \(서편·중앙 0편\)/);
 assert.match(message,/수집\n2026년 12월 14일 23:00 KST$/);
 assert.doesNotMatch(message,/확인 23:00/);
});
test('the report editor keeps full data provenance, time bands and the optional link',()=>{
 const sections=shiftReportSections(day,'T2',at(17),windowData);
 assert.equal(sections.date,'2026/12/15 · T2');
 assert.deepEqual(sections.upcoming.map(row=>row.text),[
  '18:00–19:00 → 19:00–20:00 KST','전체 출발 예정 23편 → 16편','동편·중앙 포함 9편 → 9편',
 ]);
 assert.deepEqual(sections.basis.map(row=>row.text),[
  '인천국제공항공사 운항자료 수집','2026년 12월 15일 17:00 KST','최종 확인','2026년 12월 15일 18:00 KST',
 ]);
 assert.equal(sections.link[0].url,'https://koretaildata.com/ko?insight=briefing&via=team');
 assert.deepEqual(shiftReportSections(day,'T1',null,windowData).upcoming,[]);
});
test('missing time windows do not leak a previous day or convert missing data to zero',()=>{
 const text=shareText(handoffDocument('2026-12-16','T2',null,windowData));
 assert.match(text,/2026\/12\/16 T2 근무 전달/);
 assert.doesNotMatch(text,/2026-12-15|0편|23편|16편/);
 assert.doesNotMatch(shareText(handoffDocument(day,'T1',at(17),windowData)),/23편/);
 const zero=shareText(handoffDocument(day,'T2',at(17),{...windowData,current:{...current,area:null,total:0},next:null}));
 assert.match(zero,/0편/);assert.doesNotMatch(zero,/→|동편/);
});
