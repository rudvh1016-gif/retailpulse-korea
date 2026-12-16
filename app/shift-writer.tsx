'use client';
import {Closing} from './seller-closing';
import type {ClosingData} from '../lib/seller-report';
import {useState} from 'react';
import {buildReport,clearDraft,entryLabels,loadDraft,persistDraft,phrases,topics,type Audience,type Draft,type Entry,type ReportFacts,type Topic} from '../lib/report-writer';

type Mode=Audience|'basic';
const modes=[['basic','간단 전달'],['team','교대 인계'],['office','본사 보고']] as const;

export function useShiftWriter(facts?:ReportFacts,closing?:ClosingData,reset?:()=>void,hidePack=false) {
  const [mode,setMode]=useState<Mode>(()=>closing&&typeof location!=='undefined'&&location.hash==='#shift-report'?'office':'basic');
  const [drafts,setDrafts]=useState<Partial<Record<Audience,Draft>>>(()=>mode==='office'&&facts?{office:loadDraft('office',facts.scope)}:{});
  const [confirm,setConfirm]=useState(false);
  if(!facts)return {};
  const scope=facts.scope;
  function select(value:Mode) {
    setConfirm(false);
    if(value!=='basic'&&!drafts[value])setDrafts({...drafts,[value]:loadDraft(value,scope)});
    reset?.();setMode(value);
  }
  const picker=<div className="writer-modes" role="group" aria-label="공유할 문구">
    {modes.map(([key,label])=><button key={key} type="button" aria-pressed={mode===key} onClick={()=>select(key)}>{label}</button>)}
  </div>;
  if(mode==='basic')return {picker};
  const kind=mode;
  const draft=drafts[kind]!;
  const labels=entryLabels(kind);
  function update(value:Draft){setDrafts({...drafts,[kind]:value});setConfirm(false);}
  function edit(patch:Partial<Draft>){
    const next={...draft,...patch};
    update(draft.saved?persistDraft(kind,scope,next):next);
  }
  function fill(key:keyof Entry,value:string) {edit({entry:{...draft.entry,[key]:value}});}
  const editor=<div className="writer-form" id="shift-report">
    {kind==='office'&&closing&&<Closing data={closing}/>}
    <label>제목<input value={draft.title} autoComplete="off" maxLength={48} onChange={e=>edit({title:e.target.value})}/></label>
    <fieldset><legend>포함할 공항 자료</legend>
      {(Object.keys(topics) as Topic[]).map(key=><label key={key}>
        <input type="checkbox" checked={draft.topics.includes(key)} onChange={e=>edit({topics:e.target.checked?[...draft.topics,key]:draft.topics.filter(t=>t!==key)})}/>
        {topics[key]}
      </label>)}
    </fieldset>
    <label>매번 사용할 문구<textarea rows={2} maxLength={240} autoComplete="off" value={draft.fixed} onChange={e=>edit({fixed:e.target.value})} placeholder="예) 아래 내용은 교대 전 확인 기준입니다."/></label>
    <p className="writer-help">아래 내용은 {facts.date}의 선택 구역에만 남습니다. 고객 정보나 회사 기밀은 입력하지 마세요.</p>
    {(Object.keys(labels) as (keyof Entry)[]).map(key=><label key={key}>
      {labels[key]}<textarea rows={2} autoComplete="off" maxLength={360} value={draft.entry[key]} onChange={e=>fill(key,e.target.value)}
        placeholder={key==='situation'?'예) 오후 문의가 늘었습니다.':key==='action'?'예) 진열을 정리했습니다.':'직접 입력하거나 아래에서 문구를 골라 보세요.'}/>
    </label>)}
    <div className="writer-phrases" role="group" aria-label="확인·요청 문구 추가">
      {phrases[kind].filter(x=>!hidePack||!x.includes('포장재')).map(phrase=>{
        const next=[draft.entry.request,phrase].filter(Boolean).join('\n');
        const added=draft.entry.request.split('\n').includes(phrase);
        return <button type="button" key={phrase} disabled={added||next.length>360} onClick={()=>fill('request',next)}>{added?'✓':'＋'} {phrase}</button>;
      })}
    </div>
    <p className="writer-help">첫 저장 후 이 양식과 날짜별 기록은 이 브라우저에서만 자동 저장됩니다.</p>
    <div className="writer-save">
      {!draft.saved&&<button type="button" onClick={()=>update(persistDraft(kind,scope,draft))}>이 기기에 저장</button>}
      <button type="button" onClick={()=>setConfirm(true)}>이 양식 삭제</button>
    </div>
    {confirm&&<div className="writer-confirm">이 양식과 해당 날짜별 기록을 모두 지울까요?
      <button type="button" onClick={()=>setConfirm(false)}>취소</button>
      <button type="button" onClick={()=>update(clearDraft(kind,draft))}>모두 삭제</button>
    </div>}
    <p className="writer-help" role="status">{draft.message}</p>
  </div>;
  return {picker,editor,report:buildReport(kind,draft,facts)};
}
