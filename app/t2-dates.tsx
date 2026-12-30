import {useRef,useState} from 'react';
import {GlanceIcon} from './glance-icons';
import {shiftKstDay} from '../lib/kst';
import {firstDate,parsePeriod,periodKey,presets,sameWeekdays,type Period} from '../lib/t2-period';

const marker=<span>대한항공·아시아나 <span>통합 기준일 2026.12.17</span></span>;
export function T2Dates({today,initial,selected,apply,before,after,name}:{
 today:string;initial:Period;selected?:Period;apply:(value?:Period)=>void;before:string;after:string;name:string
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [draft,setDraft]=useState(initial);
 const [match,setMatch]=useState(false);
 const {week,month}=presets(today);
 const value=match?sameWeekdays(draft.launch,draft.end):draft;
 const matches=(p:Period)=>!!value&&periodKey(value)===periodKey(p);
 const standard=matches(initial);
 const ok=value&&(standard||parsePeriod(periodKey(value),today));
 function field(key:keyof Period,title:string,locked=false){
  return <label>{title}<input type="date" min={firstDate} max={shiftKstDay(today,-1)} disabled={locked}
   value={locked?value?.[key]??'':draft[key]} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>;
 }
 function preset(p:Period){setMatch(false);setDraft(p)}
 return <>
  <button className="kr-range" aria-haspopup="dialog" onClick={()=>{preset(selected??initial);dialog.current?.showModal()}}>
   <small>{marker}<strong><GlanceIcon name="date" size={19}/>기간 선택</strong></small>
   <span className="kr-compare-dates"><span>{selected?'기준 · '+selected.start.slice(0,4)+'년':'통합 전'} <b>{before}</b></span><span>{selected?'비교 · '+selected.end.slice(0,4)+'년':name} <b>{after}</b></span></span>
  </button>
  <dialog className="kr-picker" ref={dialog} aria-label="비교 기간 선택" onKeyDown={e=>e.stopPropagation()} onCancel={e=>e.stopPropagation()}>
   <div className="kr-line"><strong className="kr-picker-title">비교 기간 선택</strong><button onClick={()=>dialog.current?.close()}>취소</button></div>
   <small>{marker}</small>
   <div className="kr-presets"><button aria-pressed={matches(initial)} onClick={()=>preset(initial)}>통합 전후</button>
    <button aria-pressed={matches(month)} onClick={()=>preset(month)}>{today.endsWith('-01')?'지난 두 달':'이번 달 MTD'}</button>
    <button aria-pressed={matches(week)} onClick={()=>preset(week)}>최근 7일</button></div>
   <strong>비교 기간</strong>
   <div className="kr-fields">{field('launch','비교 시작일')}{field('end','비교 종료일')}</div>
   <div className="kr-line"><strong>기준 기간</strong><label className="kr-match"><input type="checkbox" checked={match} onChange={e=>setMatch(e.target.checked)}/> 동일 요일 비교</label></div>
   <div className="kr-fields">{field('start','기준 시작일',match)}{field('before','기준 종료일',match)}</div>
   <small role="status">{!ok?'어제까지 각 62일 이내로, 기준 기간이 먼저 끝나게 선택해 주세요.':match?'같은 요일로 시작하는 직전 기간과 일평균을 비교해요.':'직접 선택은 기간별 최대 62일 · 어제까지 일평균 비교'}</small>
   <button className="kr-apply" disabled={!ok} onClick={()=>{if(ok&&value){apply(standard?undefined:value);dialog.current?.close()}}}>일평균 비교하기</button>
  </dialog>
 </>;
}
