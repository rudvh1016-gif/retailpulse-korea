import test from 'node:test';
import assert from 'node:assert/strict';
import {shareText} from '../lib/prep-share';
import {handoffDocument, resolveShiftView} from '../lib/shift-handoff';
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
test('handoff lists terminal and centre-inclusive area separately, never sender preferences',()=>{
 const message=shareText(handoffDocument(day,'T2',at(17),windowData));
 assert.match(message,/23편 → 16편/);assert.match(message,/동편·중앙 포함.*9편 → 9편/);
 assert.match(message,/17:00/);assert.match(message,/18:00/);
 assert.doesNotMatch(message,/06:30|17:30|증가|매장명|근무시간|terminal=|side=|industry=|memo=/);
 assert.equal(message.match(/https?:\S+/g)?.[0],'https://koretaildata.com/ko?insight=briefing&via=team');
});
test('missing time windows do not leak a previous day or convert missing data to zero',()=>{
 const text=shareText(handoffDocument('2026-12-16','T2',null,windowData));
 assert.doesNotMatch(text,/2026-12-15|0편|23편|16편/);
 assert.doesNotMatch(shareText(handoffDocument(day,'T1',at(17),windowData)),/23편/);
 const zero=shareText(handoffDocument(day,'T2',at(17),{...windowData,current:{...current,area:null,total:0},next:null}));
 assert.match(zero,/0편/);assert.doesNotMatch(zero,/→|동편/);
});
