import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupHolidayDates,holidayCards,normalizeHolidayName} from '../lib/holiday-dates';
import {dateSpans} from '../lib/airport-period/ui.mjs';

test('dates collapse only contiguous records and retain boundary years',()=>{
 const month=Array.from({length:30},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0'));
 assert.equal(dateSpans(month),'11/1~11/30');
 assert.equal(dateSpans(month.filter(day=>day!=='2026-11-02')),'11/1, 11/3~11/30');
 assert.equal(dateSpans(['2026-12-31','2027-01-01'],true),'2026/12/31~2027/1/1');
 assert.equal(dateSpans([]),'');
});

test('Christmas aliases group matching schedules while preserving each source and regional date range',()=>{
 const events=['성탄절','미국 크리스마스','성탄절·다음 날','독립기념일'].map((name,i)=>({
  id:String(i),name,countryLabel:i===1?'미국':'영국',kind:'holiday',start:'2026-12-25',end:i===2?'2026-12-26':'2026-12-25',
 }));
 assert.deepEqual(groupHolidayDates(events).map(g=>[g.title,g.events.length]),[['크리스마스',2],['크리스마스',1],['독립기념일',1]]);
 assert.equal(groupHolidayDates(events,false).length,4);
});

test('one Christmas preview across adjacent local holidays without counting countries twice',()=>{
 const events=[
  ['체코','크리스마스 연휴','2026-12-24','2026-12-26'],
  ['영국','성탄절','2026-12-25','2026-12-25'],
  ['영국','성탄일','2026-12-25','2026-12-25'],
  ['미국','Christmas Day','2026-12-25','2026-12-25'],
  ['하와이','크리스마스','2026-12-25','2026-12-25'],
  ['스웨덴','성탄절·다음 날','2026-12-25','2026-12-26'],
  ['대만','행헌기념일','2026-12-25','2026-12-25'],
  ['미국','크리스마스','2027-12-25','2027-12-25'],
 ].map(([countryLabel,name,start,end],index)=>({id:String(index),country:['미국','하와이'].includes(countryLabel)?'US':countryLabel,countryLabel,name,start,end,kind:'public_holiday'}));
 const cards=holidayCards(events);
 assert.deepEqual(cards.map(c=>[c.title,c.span,c.countryCount]),[
  ['크리스마스','12/24~12/26',4],['행헌기념일','12/25',1],['크리스마스','12/25',1],
 ]);
 assert.deepEqual(cards[0].ranges.map(r=>r.events.length),[1,4,1]);
 assert.equal(holidayCards(events,false).length,events.length);
 assert.equal(normalizeHolidayName('정교회 성탄절'),'정교회 크리스마스');
});
