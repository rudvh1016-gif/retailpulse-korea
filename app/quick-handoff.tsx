'use client';
import type {Lang} from './retailpulse-data';
import type {QuickFacts,QuickField,QuickSelection} from '../lib/shift-handoff';

const words={
 ko:{include:'공유할 정보',window:'시간대별 출발편',today:'오늘 주요 목적지',day:'선택일 주요 목적지',volume:'근무 중 출발편',peak:'출발편 최다 시간',link:'오늘 브리핑 링크 포함',checks:'다음 조 확인 사항',tasks:['탑승구 변경','포장재 수량','진열대 빈자리','대체 상품'],memo:'특이사항',hint:'예) 인기 상품 재입고 시 진열 부탁드려요',preview:'공유 미리보기',empty:'정보를 선택하거나 특이사항을 입력해 주세요',missing:'자료 없음'},
 en:{include:'Include in message',window:'Upcoming flights',today:'Top destinations today',day:'Top destinations on this date',volume:'Shift departures',peak:'Busiest hour',link:'Briefing link',checks:'Next shift checks',tasks:['Gate changes','Packaging','Shelf gaps','Substitutes'],memo:'Notes',hint:'Add a note for the next shift',preview:'Preview',empty:'Choose an item or add a note',missing:'No data'},
 zh:{include:'分享内容',window:'接下来出发的航班',today:'今日主要目的地',day:'所选日期主要目的地',volume:'当班出发航班',peak:'出发高峰时段',link:'简报链接',checks:'下一班确认事项',tasks:['登机口变更','包装材料','货架空位','替代商品'],memo:'注意事项',hint:'输入交班时需要说明的事项',preview:'分享预览',empty:'请选择内容或填写注意事项',missing:'暂无数据'},
 ja:{include:'共有する情報',window:'直近の出発便',today:'本日の主な目的地',day:'選択日の主な目的地',volume:'勤務中の出発便数',peak:'出発のピーク',link:'案内リンク',checks:'次のシフトの確認事項',tasks:['搭乗口の変更','包装資材','棚の空き','代替商品'],memo:'特記事項',hint:'次のシフトに伝える内容を入力',preview:'共有プレビュー',empty:'項目を選ぶか特記事項を入力してください',missing:'データなし'},
};

function toggle<T>(values:T[],item:T){
 return values.includes(item)?values.filter(value=>value!==item):[...values,item];
}

export function QuickEditor({lang,facts,value,change,detailed,empty}:{lang:Lang;facts:QuickFacts;value:QuickSelection;change:(next:QuickSelection)=>void;detailed:boolean;empty:boolean}){
 const t=words[lang];
 const choices:[QuickField,string,boolean][]=[
  ['window',t.window,!!facts.window],['destinations',facts.today?t.today:t.day,!!facts.destinations.length],
  ['volume',t.volume,!!facts.volume],['peak',t.peak,!!facts.peak],
 ];
 return <div className="quick-editor">
  {!detailed&&<fieldset><legend>{t.include}</legend><div>{choices.map(([key,label,available])=>
   <button type="button" key={key} disabled={!available} aria-pressed={available&&value.fields.includes(key)}
    onClick={()=>change({...value,fields:toggle(value.fields,key)})}>
    {label}{!available&&<small>{t.missing}</small>}
   </button>)}</div></fieldset>}
  <fieldset><legend>{t.checks}</legend><div>{t.tasks.map((label,index)=>
   <button type="button" key={label} aria-pressed={value.tasks.includes(index)}
    onClick={()=>change({...value,tasks:toggle(value.tasks,index)})}>{label}</button>)}</div></fieldset>
  <label><span>{t.memo}<small aria-hidden="true">{value.memo.length}/300</small></span>
   <textarea value={value.memo} rows={2} maxLength={300} autoComplete="off" placeholder={t.hint}
    onChange={e=>change({...value,memo:e.target.value})}/>
  </label>
  {!detailed&&<label className="quick-link"><input type="checkbox" checked={value.fields.includes('link')}
    onChange={()=>change({...value,fields:toggle(value.fields,'link')})}/>{t.link}</label>}
  {empty&&<p role="status">{t.empty}</p>}
 </div>;
}
export const previewLabel=(lang:Lang)=>words[lang].preview;
