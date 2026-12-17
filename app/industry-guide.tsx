'use client';

import { useId, useRef, useState } from 'react';
import { industryOrder } from '../lib/industry-ids';
import type { Lang, Terminal } from './retailpulse-data';
import { checklistPhaseLabels, checklistPhaseOrder, industryProfiles, type IndustryId } from '../lib/industry-guidance';
import { airportStoreAreas, counterGuide, counterPhrases, counterSituations, industryPlaybooks, type AirportStoreArea } from '../lib/industry-playbooks';
// The guide's stylesheet (./industry-scenes.css) ships with the shell, which
// imports it and is the only place the guide renders. Importing it here as
// well made the bundler give that CSS-only module a chunk of its own: an empty
// script that is never written to dist/ yet was modulepreloaded on every page,
// so each visit paid one failed request for it.

const text = (lang: Lang, ko: string, en: string, zh: string, ja: string) => ({ ko, en, zh, ja })[lang];
const names: Record<Lang,string> = {ko:'한국어', en:'English', zh:'中文', ja:'日本語'};
const industryIcons: Record<IndustryId,string> = {
  beauty:'M4 10h7v11H4zM5 10V5l5-3v8m4-4h7l-1 11h-5L14 6Zm1 11v4h5v-4',
  fashion:'M8 3 2 7l3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 0 1-8 0Z',
  food:'M3 8h14v4a7 7 0 0 1-7 7 7 7 0 0 1-7-7V8Zm14 1h2a3 3 0 0 1 0 6h-2M7 3v2m5-2v2M3 21h15',
  convenience:'M4 6h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm5 0V3h6v3m-3 4v6m-3-3h6',
  popup:'M3 10h18v4H3zM5 14v7h14v-7M12 10v11m0-11C2 10 5 0 9 4l3 6Zm0 0c10 0 7-10 3-6Z',
  tourism:'M5 6h14v14H5zM9 6V3h6v3m-7 14v1m8-1v1M9 10v6m6-6v6',
  liquor:'M4 21V10l2-4V3h4v3l2 4v11H4Zm0-9h8M4 17h8m4-9h5v4a2.5 2.5 0 0 1-5 0V8Zm2.5 7v6M16 21h5',
  luxury:'M2 9l5-6h10l5 6-10 12L2 9Zm0 0h20M12 3 8 9l4 12 4-12-4-6Z',
};
function GuideIcon({path}:{path:string}) {
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>;
}

function CustomerPhrase({lang,industry}:{lang:Lang;industry:IndustryId}){
  const [spoken,setSpoken]=useState(lang);
  const [situation,setSituation]=useState(0);
  const card=useRef<HTMLDialogElement>(null);
  const phrase=counterPhrases(industry)[situation];
  const show=text(lang,'손님께 보여주기','Show customer','展示给顾客','お客様に見せる');
  return <section className="counter-phrase">
    <h3>{text(lang,'손님께 건넬 한마디','What to say','接待用语','接客のひとこと')}</h3>
    <button type="button" className="counter-show" aria-haspopup="dialog" onClick={()=>card.current?.showModal()}>
      <GuideIcon path="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>{show}
    </button>
    <div className="counter-languages" role="group" aria-label={text(lang,'응대 언어','Customer language','接待语言','接客言語')}>
      {(Object.keys(names) as Lang[]).map(code=><button key={code} type="button" lang={code} aria-pressed={spoken===code}
        onClick={()=>setSpoken(code)}>{names[code]}</button>)}
    </div>
    <div className="counter-situations" role="group" aria-label={text(lang,'응대 상황','Situation','接待场景','接客場面')}>
      {counterSituations.map((option,index)=><button type="button" key={index} aria-pressed={index===situation} onClick={()=>setSituation(index)}>{option[lang]}</button>)}
    </div>
    <div className="counter-line" aria-live="polite">
      <p lang={spoken}>{phrase[spoken]}</p>
      {spoken!==lang && <small lang={lang}>{phrase[lang]}</small>}
    </div>
    <dialog className="counter-card" ref={card} aria-label={show} onClick={e=>{if(e.target===e.currentTarget)card.current?.close();}}>
      <div>
        <header><b>KORETAIL</b><button type="button" aria-label={text(lang,'닫기','Close','关闭','閉じる')} onClick={()=>card.current?.close()}><GuideIcon path="M6 6l12 12M6 18 18 6"/></button></header>
        <div lang={spoken}>{phrase[spoken]}</div>
      </div>
    </dialog>
  </section>;
}

function ShiftChecklist({lang,industry,interactive}:{lang:Lang;industry:IndustryId;interactive:boolean}) {
  const rows=industryProfiles[industry].checklist[lang];
  const [checked,setChecked]=useState<number[]>([]);
  const [phase,setPhase]=useState(checklistPhaseOrder[0]);
  const heading=interactive?text(lang,'근무 체크리스트','Shift checklist','当班清单','勤務チェックリスト')
    :text(lang,'오픈 전 · 혼잡 시간 · 마감 체크리스트','Opening · busy period · closing checklist','开店前·繁忙时段·打烊清单','開店前・混雑時・閉店のチェックリスト');
  return <details className="operating-checklist">
    <summary>{heading}{interactive&&<span aria-live="polite">{checked.length} / {rows.length}</span>}</summary>
    {interactive&&<div className="counter-phases" role="group" aria-label={heading}>
      {checklistPhaseOrder.map(key=><button type="button" key={key} aria-pressed={phase===key} onClick={()=>setPhase(key)}>{checklistPhaseLabels[key][lang]}</button>)}
    </div>}
    <div className="checklist-groups">{checklistPhaseOrder.map(key=><section className="checklist-phase" key={key} hidden={interactive&&key!==phase}>
      <h3 data-heading="subsection" className={interactive?'sr-only':undefined}><span className="heading-marker" aria-hidden="true"/>{checklistPhaseLabels[key][lang]}</h3>
      <ul className="checklist-rows">{rows.map(([when,label,action],index)=>when!==key?null:<li key={index}>
        {interactive?<label><input type="checkbox" checked={checked.includes(index)} onChange={e=>{
          const on=e.currentTarget.checked;
          setChecked(prev=>on?[...prev,index]:prev.filter(i=>i!==index));
        }}/><strong>{label}</strong><span className="checklist-action">{action}</span></label>:<><strong>{label}</strong><p>{action}</p></>}
      </li>)}</ul>
    </section>)}</div>
    {interactive&&<div className="counter-progress">
      <small>{text(lang,'이 화면을 벗어나거나 매장 설정을 바꾸면 초기화됩니다.','Resets when you leave or change stores.','离开页面或更换店铺时重置。','画面を離れるか店舗を変更するとリセットされます。')}</small>
      <button type="button" disabled={!checked.length} onClick={()=>setChecked([])}>{text(lang,'체크 해제','Clear checks','清空勾选','チェックを外す')}</button>
    </div>}
  </details>;
}

export function IndustryGuide({ lang, industry, onIndustryChange, airport }: {
  lang: Lang;
  industry: IndustryId | null;
  onIndustryChange: (value: IndustryId) => void;
  airport?: { terminal: Terminal; direction: 'departure' | 'arrival' };
}) {
  const id=useId();
  const [storeArea,setStoreArea]=useState<AirportStoreArea>(airport?.direction==='arrival'?'arrival':'landside');
  const playbook=industry?industryPlaybooks[industry]:null;
  const hasNewScene=industry==='beauty'||industry==='convenience';
  const location=airport&&<div className="operating-location">
    <label htmlFor={id+'-location'}>{text(lang,'내 매장 위치','My store area','我的店铺区域','店舗の区域')}</label>
    <select id={id+'-location'} value={storeArea} onChange={e=>setStoreArea(e.target.value as AirportStoreArea)}>
      {(Object.keys(airportStoreAreas) as AirportStoreArea[]).map(value=><option key={value} value={value}>{airportStoreAreas[value].label[lang]}</option>)}
    </select>
  </div>;
  const limits=<p className="truth-note">{text(lang,'일반 운영 제안이며 매출·방문자 수 예측이 아닙니다.','General operating suggestions, not sales or store-visitor forecasts.','一般运营建议，不是销售额或到店人数预测。','一般的な運営の提案であり、売上・来店者数の予測ではありません。')}</p>;
  const priorities=playbook&&<div className="operating-priorities" key={industry}>
    {playbook.priorities.map((priority,index)=><article className="operating-priority" key={index}>
      <h4>{priority.title[lang]}</h4>
      <p>{priority.action[lang]}</p>
      {airport?<details><summary>{text(lang,'판단 근거와 주의점','Reasoning and limits','判断依据与注意点','判断の理由と注意点')}</summary><p>{priority.reason[lang]}</p></details>:<p>{priority.reason[lang]}</p>}
    </article>)}
  </div>;
  return <section id={airport?'airport-industry-guide':'store-industry-guide'} className="industry-section operating-guide" data-testid="industry-guide" aria-labelledby={id+'-title'}>
    <div className="section-head"><div>
      {!airport&&<p className="eyebrow">KORETAIL · {text(lang,'상시 운영 참고','GENERAL OPERATING GUIDE','日常运营参考','日常運営の参考')}</p>}
      <h2 data-heading="section" id={id+'-title'}><span className="heading-marker" aria-hidden="true"/>{airport
        ? text(lang,'공항 매장 근무 가이드','Airport store guide','机场店铺工作指南','空港店舗の勤務ガイド')
        : text(lang,'우리 업종에 맞는 실행 가이드','Put the signals to work for your store','适合本业态的执行指南','業種に合った実行ガイド')}</h2>
    </div>{location}</div>
    {!airport&&limits}
    <div className="industry-tabs" role="group" aria-label={text(lang,'업종 선택','Select a business type','选择业态','業種を選択')}>
      {industryOrder.map(value=><button key={value} type="button" className={industry===value?'active':''} aria-pressed={industry===value}
        onClick={()=>onIndustryChange(value)}>{airport&&<GuideIcon path={industryIcons[value]}/>}{industryProfiles[value].label[lang]}</button>)}
    </div>
    {!industry||!playbook?<p className="prep-note" data-testid="industry-unselected">{text(lang,'업종을 선택하면 내 매장에 맞는 점검 목록을 볼 수 있습니다.','Choose a business type to see your checklist.','选择业态即可查看检查清单。','業種を選択するとチェックリストが表示されます。')}</p>
    :airport?<>
      <div className="counter-desk">
        <div className="airport-operating-context operating-focus">
          <div aria-live="polite">
            <h3>{counterGuide[industry].task[lang]}</h3>
            <p>{airportStoreAreas[storeArea].action[lang]}</p>
          </div>
          <figure className="airport-shop-model">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={'/airport-models/shop-'+industry+'.webp'} width="1200" height="900" alt="" loading="lazy" decoding="async"/>
            <figcaption className="sr-only">{text(lang,'업종별 개념 매장 모형 · 실제 공항 매장 위치가 아닙니다.','Concept store model, not an actual airport store location.','行业概念店铺模型，并非实际机场店铺位置。','業種別の概念店舗模型です。実際の空港店舗の位置ではありません。')}</figcaption>
          </figure>
        </div>
        <CustomerPhrase key={lang+industry} lang={lang} industry={industry}/>
      </div>
      <ShiftChecklist key={[industry,storeArea,airport.terminal].join('-')} lang={lang} industry={industry} interactive/>
      <details className="counter-advice" key={industry}>
        <summary>{text(lang,'업무별 안내와 주의사항','Tasks and precautions','业务指南和注意事项','業務別の案内と注意点')}</summary>
        <p className="airport-industry-note">{playbook.airport[lang]}</p>
        {priorities}
        <div className="operating-links">
          <a href="https://www.airport.kr/ap_ko/905/subview.do" target="_blank" rel="noopener noreferrer">{text(lang,'인천공항 반입 제한 안내','Airport carriage guidance (Korean)','机场携带限制指南（韩语）','空港持込制限案内（韓国語）')} ↗</a>
          <a href="https://www.airport.kr/ap_ko/1014/subview.do" target="_blank" rel="noopener noreferrer">{text(lang,'면세 액체류·환승 FAQ','Duty-free liquids / transfer FAQ (Korean)','免税液体与转机常见问题（韩语）','免税液体・乗継FAQ（韓国語）')} ↗</a>
        </div>
        <strong>{text(lang,'상시 운영 참고','General operating guide','日常运营参考','日常運営の参考')}</strong>
        {limits}
      </details>
    </>:<>
      <div className="store-operating-scene" key={industry}>
        <figure className="store-industry-model">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={hasNewScene?'/visuals/industry/v1/'+industry+'-960.webp':'/airport-models/shop-'+industry+'.webp'}
            srcSet={hasNewScene?'/visuals/industry/v1/'+industry+'-480.webp 480w, /visuals/industry/v1/'+industry+'-960.webp 960w':undefined}
            sizes="(max-width: 760px) calc(100vw - 48px), 440px" width="960" height="720" alt="" loading="lazy" decoding="async"/>
          <figcaption className="prep-note">{text(lang,'운영 공간 예시 · 실제 매장 배치가 아닙니다.','Example operating space, not an actual store layout.','运营空间示意，并非实际店铺布局。','店舗空間の例であり、実際のレイアウトではありません。')}</figcaption>
        </figure>
        <div className="operating-focus"><h3 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{industryProfiles[industry].label[lang]}</h3><p>{playbook.focus[lang]}</p></div>
      </div>
      {priorities}
      <ShiftChecklist key={industry} lang={lang} industry={industry} interactive={false}/>
    </>}
  </section>;
}
