import test from 'node:test';
import assert from 'node:assert/strict';
import {newDraft,loadDraft,persistDraft,clearDraft,buildReport,reportKey,type ReportFacts} from '../lib/report-writer';
import {shareText} from '../lib/prep-share';
const scope='2026-12-16/T2/WEST';
const facts:ReportFacts={scope,date:'2026-12-16 · T2',warning:[{kind:'note',text:'일부 자료'}],
 basis:[{kind:'note',text:'인천국제공항공사 09:00 KST'}],
 groups:{volume:[{kind:'item',text:'선택 근무 전체 0편'}],destinations:[],peak:[],comparison:[],
 hours:[{kind:'text',text:'근무 06:00–16:00'}],actions:[],upcoming:[],link:[{kind:'note',text:'https://koretaildata.com/ko?insight=briefing&via=team'}]}};

test('reports include only selected public facts and typed lines, with source and partial status',()=>{
 const draft=newDraft('office');
 draft.entry.situation='현장 점검\n처리 대기';
 const text=shareText(buildReport('office',draft,facts));
 assert.match(text,/전체 0편/);
 assert.match(text,/자료 없음/);
 assert.match(text,/일부 자료/);
 assert.match(text,/인천국제공항공사/);
 assert.match(text,/현장 점검\n처리 대기/);
 assert.doesNotMatch(text,/06:00|https:/);
 draft.topics=['hours','link'];
 assert.match(shareText(buildReport('office',draft,facts)),/06:00–16:00\n\n■ 현장 상황/);
 assert.doesNotMatch(shareText(buildReport('office',draft,facts)),/전체 0편/);
});
test('a saved format repeats across days but field notes stay on the intended day and area',t=>{
 const map=new Map<string,string>();
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
   getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)
 }});
 t.after(()=>Reflect.deleteProperty(globalThis,'localStorage'));
 const first=newDraft('office');
 first.fixed='반복 문구';first.entry.request='오늘만 확인';
 assert.equal(map.size,0);
 const saved=persistDraft('office',scope,first);
 assert.equal(saved.saved,true);
 assert.doesNotMatch(map.get(reportKey('office'))!,/인천국제공항공사|0편|06:00/);
 assert.equal(loadDraft('office',scope).entry.request,'오늘만 확인');
 for(const other of ['2026-12-16/T1/WEST','2026-12-17/T2/WEST','2026-12-16/T2/EAST']){
   const next=loadDraft('office',other);
   assert.equal(next.fixed,'반복 문구');
   assert.equal(next.entry.request,'');
 }
 assert.equal(loadDraft('team',scope).fixed,'');
 const stale=loadDraft('office',scope);
 const updated=persistDraft('office',scope,{...saved,title:'다른 창 수정'});
 assert.equal(persistDraft('office',scope,stale).saved,false);
 assert.equal(loadDraft('office',scope).title,'다른 창 수정');
 clearDraft('office',updated);
 assert.equal(map.size,0);
 map.set(reportKey('team'),'{');
 assert.equal(loadDraft('team',scope).saved,false);
 assert.equal(persistDraft('team',scope,newDraft('team')).saved,false);
});
test('blocked device storage keeps the draft in memory and does not claim a save',()=>{
 const draft=newDraft('team');
 draft.fixed='임시';
 const result=persistDraft('team',scope,draft);
 assert.equal(result.saved,false);assert.match(result.message,/저장하지 못/);assert.equal(result.fixed,'임시');
});
test('handover leads with requests and completed work before flight figures',()=>{
 const draft=newDraft('team');
 draft.entry={request:'인도 시간 확인',action:'재고 보충 완료',situation:'포장 대기'};
 const doc=buildReport('team',draft,{...facts,groups:{...facts.groups,destinations:[{kind:'item',text:'일본행 20편 · +3편(+18%)'}]}});
 assert.deepEqual(doc.lines.filter(l=>l.kind==='text').slice(1,4).map(l=>l.text),['인도 시간 확인','재고 보충 완료','포장 대기']);
 assert.match(shareText(doc),/일본행 20편 · \+3편\(\+18%\)/);
});
