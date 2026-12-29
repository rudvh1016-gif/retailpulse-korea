'use client';

import {type ReactNode,useEffect,useId,useMemo,useRef,useState} from 'react';
import type {Lang} from './retailpulse-data';
import {destinationDelta} from '../lib/shift-destination-text';
import {loadFlights,type FlightsPayload} from './flights-client';
import type {GlanceWeekReference} from '../lib/glance-week-comparison';
import {previousDestinations,buildShiftBriefing,shiftBriefingSignature,type ShiftBriefingResult,type ShiftComparison,type ShiftReason} from '../lib/shift-briefing';
import {useAirportHistory} from './airport-history-client';
import {saveBusinessPreferences,useBusinessPreferences} from './business-preferences';
import {HOUR_CHOICES,type BusinessPreferences} from '../lib/business-preferences';
import {industryLabels,type IndustryId} from '../lib/industry-ids';
import {buildShiftStoreChecks} from '../lib/shift-store-checks';
import {CountryFlag} from './airport-country-flag';
import {PrepShare} from './prep-share';
import type {ReportFacts} from '../lib/report-writer';
import {buildShiftWindow,type ShiftWindowResult} from '../lib/shift-window';
import {briefingLink,sourceLines,kstMinute,handoffDocument,resolveShiftView,shiftReportSections,windowLines} from '../lib/shift-handoff';
import {commutePresets,shiftSlots,readSlot,writeSlot,type ShiftSlot} from '../lib/shift-presets';
import {ShiftUsage} from './shift-usage';
import {shareLink,type ShareDocument} from '../lib/prep-share';
import {siteOrigin} from './seo-config';
import {ChangeRate,CountChange} from './change-rate';
import {formatChangeRate} from '../lib/change-rate';
import {trackPersonalEvent} from '../lib/personal-analytics';
import {useTomorrowShiftSummary} from './tomorrow-shift-summary';
import type {LiveSummary} from './live-signals';
import {kstDayOf,shiftKstDay} from '../lib/kst';
import {forecastForTomorrowShift,tomorrowKst} from '../lib/airport-workday-forecast';
import type {BusinessHours,PrepTerminal} from '../lib/business-hours';
import './shift-briefing.css';

const row=(ko:string,en:string,zh:string,ja:string):Record<Lang,string>=>({ko,en,zh,ja});
const copy={
 unspecified:row('위치 미지정','Location not set','未指定位置','位置未指定'),
 storeLocation:row('매장 위치','Store location','门店位置','店舗の位置'),
 areaReference:row('매장 쪽 탑승구 참고','Gates near the store · reference','门店一侧登机口参考','店舗側の搭乗口参考'),
 westArea:row('서편·중앙 포함','West + centre','西侧·含中央','西側・中央を含む'),
 eastArea:row('동편·중앙 포함','East + centre','东侧·含中央','東側・中央を含む'),
 sideLimits:row('탑승구 위치 기준이며 매장 방문 구역을 뜻하지 않습니다.','Gate locations do not identify which stores passengers visit.','登机口位置不代表旅客会到访的门店区域。','搭乗口の位置は来店するエリアを示しません。'),
 destinations:row('주요 출발 목적지','Main destinations','主要出发目的地','主な出発先'),
 topSix:row('상위 6곳','Top 6','前6位','上位6地域'),
 destinationBasis:row('국가·지역 기준 · 승객 국적과 다름','Countries and regions · not passenger nationality','按国家与地区·不代表旅客国籍','国・地域別・旅客の国籍とは異なります'),
 destinationPartial:row('확인된 목적지 기준 · 전체 순위 미확정','Verified destinations only · full ranking unconfirmed','仅已确认目的地·整体排名未确定','確認できた目的地のみ・全体順位は未確定'),
 destinationUnknown:row('목적지 미확인','Unknown destination','目的地未确认','目的地未確認'),
 destinationEmpty:row('확인된 목적지 자료가 없습니다.','No verified destination data.','暂无已确认的目的地资料。','確認できた目的地資料がありません。'),
 allDestinations:row('전체 목적지','All destinations','全部目的地','すべての目的地'),
 details:row('구역·목적지·비교 자세히','Area, destinations and comparisons','区域、目的地与比较详情','エリア・目的地・比較の詳細'),
 title:row('내 근무 브리핑','My shift briefing','我的当班简报','勤務ブリーフィング'),
 intro:row('근무 시간에 출발편이 가장 많은 때를 확인하세요','Save your work location and hours to see relevant changes and preparation.','保存工作区域和时间，即可查看相关变化与准备事项。','勤務場所と時間を保存すると、関連する変化や準備をすぐ確認できます。'),
 edit:row('설정 변경','Edit settings','修改设置','設定を変更'),
 terminal:row('터미널','Terminal','航站楼','ターミナル'),
 zone:row('매장 위치 (선택)','Store location (optional)','门店位置（选填）','店舗の位置（任意）'),
 all:row('터미널 전체','Whole terminal','整个航站楼','ターミナル全体'),
 west:row('서편 근무','West-side store','西侧门店','西側の店舗'),
 east:row('동편 근무','East-side store','东侧门店','東側の店舗'),
 industry:row('업종','Business type','业态','業種'),
 selectIndustry:row('업종 선택','Choose business type','选择业态','業種を選択'),
 unselected:row('업종 선택 전','Business type not selected','尚未选择业态','業種未選択'),
 start:row('근무 시작','Shift starts','上班时间','勤務開始'),
 end:row('근무 종료','Shift ends','下班时间','勤務終了'),
 chooseTime:row('시간 선택','Select time','选择时间','時間を選択'),
 wholeDay:row('하루 전체','Whole day','全天','終日'),
 save:row('저장하고 보기','Save and view','保存并查看','保存して表示'),
 cancel:row('취소','Cancel','取消','キャンセル'),
 device:row('이 기기에만 저장돼요','Saved on this device for your next visit.','保存在本设备，下次访问将使用相同条件。','この端末に保存し、次回も同じ条件で表示します。'),
 previewDevice:row('시안에서는 이번 화면에만 적용됩니다. 서비스 적용 시 이 기기에 저장됩니다.','Preview changes apply to this screen only; the service saves them on this device.','预览中仅应用于本画面；服务启用后将保存在本设备。','プレビューではこの画面にのみ適用します。サービスでは端末に保存します。'),
 failed:row('이 기기에 저장하지 못했습니다. 이번 방문에만 적용됩니다. 탭을 닫으면 사라집니다.','Could not save on this device. Applied for this visit only.','无法保存在本设备，仅在本次访问中使用。','この端末に保存できません。今回の訪問にのみ適用します。'),
 saved:row('근무 조건을 저장했습니다.','Shift settings saved.','已保存当班条件。','勤務条件を保存しました。'),
 savedBasis:row('저장한 근무 기준','Your saved shift','已保存的当班条件','保存した勤務条件'),
 current:row('내 근무시간 출발편','Departures during my shift','当班时段出发航班','勤務時間の出発便'),
 confirmed:row('확인된 출발편','Verified departures','已确认出发航班','確認できた出発便'),
 flights:row('편',' flights','班','便'),
 peak:row('출발편 최다 시간','Hour with the most departures','出发航班最多的时段','出発便が最も多い時間'),
 tie:row('동률 시간 있음','Other hours tied','存在并列时段','同数の時間帯あり'),
 scheduled:row('동·서편 모두 포함 · 출발 예정시각 기준','Both sides included · scheduled departure times','包含东西两侧·按计划出发时刻','東西を含む・予定出発時刻基準'),
 t1:row('T1 전체는 탑승동 포함','Whole T1 includes the concourse','T1全体包含登机楼','T1全体は搭乗棟を含む'),
 compare:row('같은 근무시간으로 비교','Compare the same shift hours','相同当班时间对比','同じ勤務時間で比較'),
 week:row('① 지난주 같은 요일','① Same weekday last week','① 上周同一天','① 先週の同じ曜日'),
 month:row('② 전월 일평균','② Previous-month daily mean','② 上月日均','② 前月の日平均'),
 partialMonthLabel:row('② 전월 확인일 평균','② Mean of verified previous-month days','② 上月已确认日期的日均','② 前月の確認日の平均'),
 zeroDifference:row('확인일 기준 차이 0편','0-flight difference on verified days','已确认日期差值为0班','確認日基準の差0便'),
 noComparison:row('비교자료 없음','Comparison unavailable','暂无比较资料','比較資料なし'),
 currentUnverified:row('선택일 전체 자료 확인 전','Selected day not fully verified','所选日期的完整数据待确认','選択日の全データは確認前です'),
 minuteMissing:row('30분 비교자료 미확인','Half-hour history unverified','半小时比较资料未确认','30分単位の比較資料が未確認'),
 baselineMissing:row('해당 날짜 자료 없음','No data for those dates','对应日期暂无资料','該当日の資料なし'),
 baselineInvalid:row('과거 자료 검증 필요','Historical data needs verification','历史资料需验证','過去資料の検証が必要'),
 detailMissing:row('공항 전체 상세 목록 {n}편 부족','Airport-wide detailed list: {n} flights missing','机场详细列表少 {n} 班','空港全体の詳細一覧：{n}便不足'),
 detailExtra:row('공항 전체 상세 목록에 {n}편 더 있음','Airport-wide detailed list: {n} extra flights','机场详细列表多 {n} 班','空港全体の詳細一覧：{n}便多い'),
 assignedOnly:row('터미널이 확인된 편만 비교했어요. 공항 전체 미배정','Only assigned departures compared. Unassigned airport-wide','仅比较航站楼已确认的航班。全机场未分配','ターミナル確認済みの便のみ比較。空港全体の未割当'),
 aggregateOnly:row('하루 전체 편수는 확인됐어요. 시간대별 집중 구간은 확인 전이에요','Whole-day total verified; peak hours are not yet verified','全天总航班数已确认，繁忙时段尚未确认','全日の総便数は確認済み、混雑時間帯は未確認です'),
 retained:row('마지막으로 확인된 운항 자료','Last verified schedule','最近核实的航班数据','最終確認済みの運航情報'),
 retrying:row('자동으로 다시 조회하고 있어요','Rechecking automatically','正在自动重试','自動で再取得しています'),
 minuteBasis:row('확인된 30분 단위 과거 자료가 없어 정확한 비교를 보류합니다.','Exact comparison is withheld without verified half-hour history.','尚无已确认的半小时历史资料，暂不进行精确比较。','確認できた30分単位の履歴がないため、正確な比較は保留します。'),
 baseline:row('비교 기준','Baseline','比较基准','比較基準'),
 included:row('포함일','Included days','计入日期','集計日数'),
 days:row('일',' days','天','日'),
 same:row('변화 없음','No change','无变化','変化なし'),
 unchanged:row('지난 확인 이후 주요 변화가 없습니다.','No material changes since your last check.','与上次查看相比，没有主要变化。','前回確認から主な変化はありません。'),
 checked:row('지난 확인','Last checked','上次查看','前回確認'),
 comparisonSame:row('지난주·전월 비교 기준 대비 변화가 없습니다.','No change against either comparison baseline.','与上周、上月比较基准均无变化。','先週・前月の比較基準から変化はありません。'),
 prepare:row('매장에서 확인할 준비사항','Checks for your store','店内准备检查','店舗で確認する準備'),
 preparationBasis:row('업종별 기본 체크 · 실제 상태는 매장에서 확인','Routine checks for your business · verify conditions in store','业态日常检查·实际情况请在店内确认','業種別の基本チェック・実際の状態は店頭で確認'),
 preparationHint:row('눌러서 확인 순서 보기','Open for check steps','展开查看检查步骤','開いて確認手順を見る'),
 basis:row('집계·비교 기준 보기','Counting and comparison basis','查看统计与比较依据','集計・比較の基準'),
 source:row('항공편 자료 기준','Flight data as of','航班资料基准','便資料の基準'),
 boundary:row('시작 시각 포함 · 종료 시각 제외 · KST','Start inclusive · end exclusive · KST','包含开始时刻·不含结束时刻·KST','開始時刻を含む・終了時刻を除く・KST'),
 limits:row('항공편 수는 승객 수나 매장 방문·매출 예측이 아닙니다.','Flight counts do not predict passengers, store visits or sales.','航班数不代表旅客数、到店人数或销售预测。','便数は旅客数・来店数・売上の予測ではありません。'),
 more:row('매장 준비 상세 보기','Store preparation details','查看店铺准备详情','店舗準備の詳細'),
 loading:row('근무 자료를 확인하고 있습니다.','Checking shift data.','正在确认当班资料。','勤務資料を確認しています。'),
 unavailable:row('선택한 근무시간의 자료가 없습니다.','No data for the selected shift.','所选当班时间暂无资料。','選択した勤務時間の資料がありません。'),
 partial:row('일부 자료만 확인되어 전체 합계·집중 시간은 보류합니다.','Partial data; the full total and busiest hour are withheld.','仅确认部分资料，暂不显示完整总数和集中时段。','一部資料のみのため、全体合計・集中時間は保留します。'),
 overnight:row('자정을 넘는 근무는 다음 날 자료까지 필요해 현재 집계를 제공하지 않습니다.','Overnight shifts require next-day data; no total is shown yet.','跨午夜班次需要次日资料，目前不提供汇总。','日をまたぐ勤務には翌日資料が必要なため、現在は集計を表示しません。'),
 minutes:row('30분보다 세밀한 근무시간은 과거 자료와 정확히 비교할 수 없습니다.','Shift boundaries finer than 30 minutes cannot be compared exactly.','不足30分钟的班次边界无法与历史资料精确比较。','30分より細かい勤務時刻は履歴と正確に比較できません。'),
 partialMonth:row('전월 중 자료가 확인된 날짜만 평균에 포함합니다.','Only verified dates from the previous month enter the mean.','均值仅计入上月已确认资料的日期。','前月の資料を確認できた日のみ平均に含めます。'),
 sample:row('시안용 예시 자료','Example data for design review','设计预览示例数据','デザイン確認用の例'),
 savedCopy:row('복사·이미지는 저장 시점의 내용입니다.','Copied text and images keep the data shown when saved.','复制文字和图片保留保存时的资料。','コピー・画像は保存時点の内容です。'),
 unplaced:row('근무시간 내 위치 미확인','Unplaced within the shift','当班时段位置未确认','勤務時間内の位置未確認'),
 nextDay:row('다음 날','Next day','次日','翌日'),
 required:row('근무 시작과 종료 시간을 선택해 주세요.','Select the shift start and end times.','请选择上下班时间。','勤務開始・終了時間を選んでください。'),
 loadingSettings:row('저장한 근무 조건을 확인하고 있습니다.','Checking saved shift settings.','正在确认已保存的当班条件。','保存した勤務条件を確認しています。'),
};

function time(iso:string|null|undefined){if(!iso)return '—';const at=Date.parse(iso);return Number.isFinite(at)?new Date(at+9*3_600_000).toISOString().slice(11,16):'—';}
function stamp(iso:string|null|undefined){if(!iso)return '—';const at=Date.parse(iso);return Number.isFinite(at)?new Date(at+9*3_600_000).toISOString().slice(0,16).replace('T',' '):'—';}
function shortDay(day:string){return /^\d{4}-\d{2}-\d{2}$/.test(day)?`${Number(day.slice(5,7))}/${Number(day.slice(8,10))}`:day;}
function scopeLabel(preferences:BusinessPreferences,lang:Lang){return `${preferences.terminal} · ${preferences.side==='WEST'?copy.west[lang]:preferences.side==='EAST'?copy.east[lang]:copy.unspecified[lang]}`;}
function hoursText(preferences:BusinessPreferences,lang:Lang){const h=preferences.hours;return !h||h.open===h.close?copy.wholeDay[lang]:`${h.open}–${h.close}${h.close<h.open?` (${copy.nextDay[lang]})`:''}`;}
function reasonText(reason:ShiftReason|null|undefined,lang:Lang){
 return reason==='UNSUPPORTED_OVERNIGHT'?copy.overnight[lang]:reason==='UNSUPPORTED_MINUTE_HISTORY'?copy.minutes[lang]
  :reason==='MINUTE_HISTORY_MISSING'?copy.minuteMissing[lang]:reason==='BASELINE_MISSING'?copy.baselineMissing[lang]
  :reason==='BASELINE_INVALID'?copy.baselineInvalid[lang]:reason==='DETAIL_COUNT_MISMATCH'?copy.currentUnverified[lang]
  :reason==='PENDING'?copy.loading[lang]:copy.noComparison[lang];
}

function ShiftSettings({chooseTerminal,lang,preferences,industry,configured,onSave,onCancel,preview=false}:{chooseTerminal?:boolean;lang:Lang;preferences:BusinessPreferences;industry:IndustryId|null;configured:boolean;onSave:(preferences:BusinessPreferences,industry:IndustryId|null,slot?:ShiftSlot|null)=>void;onCancel:()=>void;preview?:boolean}){
 const id=useId();
 const [terminal,setTerminal]=useState<BusinessPreferences['terminal']|''>(chooseTerminal?'':preferences.terminal),[side,setSide]=useState(preferences.side??'');
 const [business,setBusiness]=useState<IndustryId|''>(industry??'');
 const [whole,setWhole]=useState(configured&&preferences.hours===null);
 const [open,setOpen]=useState(preferences.hours?.open??''),[close,setClose]=useState(preferences.hours?.close??'');
 const [error,setError]=useState(false);
 const [slot,setSlot]=useState<ShiftSlot|null>(null);
 const [slotStatus,setSlotStatus]=useState('');
 function chooseSlot(next:ShiftSlot|null) {
  setSlot(next);setError(false);setSlotStatus('');
  if(!next){setWhole(false);return;}
  const saved=readSlot(next),[,start,end]=commutePresets[shiftSlots.indexOf(next)];
  setWhole(false);setOpen(start);setClose(end);
  setSlotStatus(`${next} ${start}–${end}`+(saved&&(saved.open!==start||saved.close!==end)?' · 이전에 저장한 시간은 '+saved.open+'–'+saved.close:''));

 }
 const wholeDay=<label className="shift-whole-day"><input type="checkbox" checked={whole} onChange={event=>{setWhole(event.target.checked);setSlot(null);setError(false);}}/>{copy.wholeDay[lang]}</label>;
 return <form className="shift-settings" data-testid="shift-settings" onSubmit={event=>{event.preventDefault();if(!terminal)return;if(!whole&&(!open||!close)){setError(true);return;}onSave({version:1,place:'airport',terminal,side:side==='EAST'||side==='WEST'?side:null,hours:whole?null:{open,close}},business||null,whole?null:slot);}}>
  <div className="shift-settings-place">
   <label htmlFor={`${id}-terminal`}>{copy.terminal[lang]}<select id={`${id}-terminal`} value={terminal} required onChange={event=>setTerminal(event.target.value==='T2'?'T2':'T1')}>{chooseTerminal&&<option disabled value="">선택</option>}<option value="T1">T1</option><option value="T2">T2</option></select></label>
   <label htmlFor={`${id}-side`}>{copy.zone[lang]}<select id={`${id}-side`} value={side} onChange={event=>setSide(event.target.value==='EAST'?'EAST':event.target.value==='WEST'?'WEST':'')}><option value="">{copy.unspecified[lang]}</option><option value="WEST">{copy.west[lang]}</option><option value="EAST">{copy.east[lang]}</option></select></label>
   <label className="shift-industry-field" htmlFor={`${id}-industry`}>{copy.industry[lang]}<select id={`${id}-industry`} value={business} onChange={event=>setBusiness(event.target.value as IndustryId|'')}><option value="">{copy.selectIndustry[lang]}</option>{Object.entries(industryLabels).map(([value,label])=><option key={value} value={value}>{label[lang]}</option>)}</select></label>
  </div>
  {lang==='ko'&&!preview&&<div className="shift-time-row"><strong>근무 시간</strong>{wholeDay}</div>}
  {lang==='ko'&&!preview&&<>
   <div className="shift-slot" role="group" aria-label="근무 시간대">
    {([null,...shiftSlots] as const).map(name=><button key={name??'manual'} type="button" aria-pressed={!whole&&slot===name}
       onClick={()=>chooseSlot(name)}>{name??'직접 지정'}</button>)}
   </div>
   {slot&&<div className="shift-slot-note"><span role="status">{slotStatus}</span>
    <button type="button" className="shift-edit" onClick={()=>{
      const deleted=writeSlot(slot,null);
      setSlotStatus(deleted?'이 시간대만 삭제했어요. 지금 보고 있는 근무 설정은 유지됩니다.':'기기에서 삭제하지 못했어요. 브라우저 저장 설정을 확인하세요.');
      if(deleted){setOpen('');setClose('');}
    }}>저장한 {slot} 시간 삭제</button></div>}
  </>}
  <div className="shift-settings-hours">
   <label htmlFor={`${id}-open`}>{copy.start[lang]}<select id={`${id}-open`} value={open} disabled={whole} required={!whole} onChange={event=>{setOpen(event.target.value);setError(false);}}><option value="">{copy.chooseTime[lang]}</option>{HOUR_CHOICES.map(value=><option key={value}>{value}</option>)}</select></label>
   <label htmlFor={`${id}-close`}>{copy.end[lang]}<select id={`${id}-close`} value={close} disabled={whole} required={!whole} onChange={event=>{setClose(event.target.value);setError(false);}}><option value="">{copy.chooseTime[lang]}</option>{HOUR_CHOICES.map(value=><option key={value}>{value}</option>)}</select></label>
   {(lang!=='ko'||preview)&&wholeDay}
  </div>
  {error&&<p className="shift-setting-error" role="alert">{copy.required[lang]}</p>}
  <div className="shift-settings-footer"><p>{preview?copy.previewDevice[lang]:copy.device[lang]}</p><div><button className="shift-primary" type="submit">{copy.save[lang]}</button>{configured&&<button type="button" onClick={onCancel}>{copy.cancel[lang]}</button>}</div></div>
 </form>;
}

function ComparisonLine({comparison,lang,showBasis=false}:{comparison:ShiftComparison;lang:Lang;showBasis?:boolean}){
 const available=comparison.delta!==null&&comparison.baseline!==null;
 const unavailableReason=reasonText(comparison.reason,lang);
 const format=new Intl.NumberFormat(lang,{maximumFractionDigits:1}).format;
 return <div className="shift-comparison" data-testid={`shift-comparison-${comparison.kind.toLowerCase()}`} data-status={comparison.status} data-reason={comparison.reason??undefined} data-baseline={comparison.baseline??undefined} data-delta={comparison.delta??undefined}>
  <p>{comparison.kind==='WEEK'?copy.week[lang]:comparison.status==='PARTIAL'?copy.partialMonthLabel[lang]:copy.month[lang]}</p>
  <strong>{available?(comparison.delta===0?(comparison.status==='PARTIAL'?copy.zeroDifference[lang]:copy.same[lang]):<><CountChange delta={comparison.delta} format={format} lang={lang} unit={copy.flights[lang]}/>{comparison.percent!==null&&<> (<ChangeRate value={comparison.percent} lang={lang}/>)</>}</>):comparison.status==='LOADING'?copy.loading[lang]:unavailableReason}</strong>
  {showBasis&&<small>{available?<>{comparison.kind==='WEEK'?comparison.start:comparison.start.slice(0,7)} · {copy.baseline[lang]} {format(comparison.baseline!)}{copy.flights[lang]}{comparison.kind==='MONTH'&&<> · {copy.included[lang]} <b>{comparison.includedDates.length}/{comparison.expectedDays}{copy.days[lang]}</b></>}</>:unavailableReason===copy.noComparison[lang]?(comparison.kind==='WEEK'?comparison.start:comparison.start.slice(0,7)):unavailableReason}</small>}
 </div>;
}

function destinationName(country:string,lang:Lang){
 const name=new Intl.DisplayNames([lang],{type:'region'}).of(country)??country;
 return lang==='ko'?`${name}행`:lang==='en'?`To ${name}`:lang==='zh'?`飞往${name}`:`${name}行き`;
}

function UpcomingDepartures({data}:{data:ShiftWindowResult}){
 const {current,next,terminal}=data;
 const {area}=windowLines(data);
 const change=next?next.total-current.total:null;
 const band=(period:typeof current,label:string)=><div className="shift-hour">
  <span>{label}</span>
  <strong>{period.total.toLocaleString('ko-KR')}<small>편</small></strong>
  <time>{time(period.startAt)}–{time(period.endAt)}</time>
 </div>;
 return <div className="shift-upcoming" data-testid="shift-upcoming">
  <div className="shift-window-title"><h3>출발 예정 <span>{terminal==='all'?'T1 + T2':terminal+' 전체'}</span></h3>
   {change!==null&&<span className="shift-window-change" data-direction={change>0?'up':change<0?'down':'same'}>
    {change===0?'변동 없음':Math.abs(change)+'편 '+(change>0?'증가':'감소')}
   </span>}
  </div>
  <div className="shift-hours">
   {band(current,'앞으로 60분')}
   {next&&band(next,'다음 60분')}
  </div>
  {area?<p className="shift-window-area">{area}</p>:data.side?<p className="shift-window-area">구역별 편수 미확인</p>:null}
  <details className="shift-window-source">
   <summary>{terminal!=='T2'?'T1은 탑승동 포함 · ':''}운항 자료 {time(data.retrievedAt)} KST</summary>
   <p>인천국제공항공사 · 수집 {stamp(data.retrievedAt)} KST{data.retrievedAt!==data.checkedAt?' · 최종 확인 '+stamp(data.checkedAt)+' KST':''}</p>
  </details>
 </div>;
}

export interface ShiftBriefingViewProps {
 priorCounts?:ReadonlyMap<string,number>;
 upcoming?:ShiftWindowResult|null;
 switchTerminal?:ReactNode;
 chooseTerminal?:boolean;
 temporary?:boolean;
 resources?:ReactNode;
 lang:Lang;day:string;preferences:BusinessPreferences;industry:IndustryId|null;configured:boolean;
 /** Main figures always cover the whole terminal during the shift. */
 result:ShiftBriefingResult|null;areaReference?:ShiftBriefingResult|null;
 onSave:(preferences:BusinessPreferences,industry:IndustryId|null,slot?:ShiftSlot|null)=>void;
 tomorrowAction?:ReactNode;
 storageFailed?:boolean;previousCheck?:{unchanged:boolean;checkedAt:string}|null;preview?:boolean;businessHref?:string;
}

/** The production and review pages render the same compact briefing and share document. */
export function ShiftBriefingView({priorCounts,chooseTerminal,lang,day,resources,tomorrowAction,upcoming=null,switchTerminal,temporary,preferences,industry,configured,result,areaReference,onSave,storageFailed=false,previousCheck=null,preview=false,businessHref}:ShiftBriefingViewProps){
 const [editing,setEditing]=useState(false),[saved,setSaved]=useState(false);
 const id=useId(),format=new Intl.NumberFormat(lang,{maximumFractionDigits:1}).format;
 const current=result?.current,peak=current?.peak,destinations=current?.destinations;
 const leading=destinations?.countries.slice(0,6)??[];
 const destinationFallback=!result||current?.status==='LOADING'?copy.loading[lang]:copy.destinationEmpty[lang];
 const actions=buildShiftStoreChecks(industry,lang);
 const count=current?.total??current?.confirmed??null;
 const resultRef=useRef<HTMLParagraphElement>(null);
 const difference=current?.airportDetailDifference??0;
 const detailNote=difference===0?null:(difference<0?copy.detailMissing[lang]:copy.detailExtra[lang]).replace('{n}',format(Math.abs(difference)));
 const savedNote=current?.retained ? copy.retained[lang]+' · '+time(current.retrievedAt)+' KST' : null;
 const retrying=current?.reason&&['CURRENT_UNVERIFIED','READ_FAILED','MISSING_RECORDS','TRUNCATED_RECORDS','STALE_RECORDS','INVALID_RECORDS'].includes(current.reason);
 const partialNote=current?.status==='PARTIAL'&&current.total!==null
   ? current.unknownBuilding>0 ? `${copy.assignedOnly[lang]} ${current.unknownBuilding}${copy.flights[lang]}` : copy.aggregateOnly[lang]
   : copy.partial[lang];
 const lastUnchanged=previousCheck?.unchanged===true&&current?.status==='READY';
 const condition=`${scopeLabel(preferences,lang)} · ${hoursText(preferences,lang)} · ${industry?industryLabels[industry][lang]:copy.unselected[lang]}`;
 const mainScope=`${preferences.terminal} ${copy.all[lang]} · ${hoursText(preferences,lang)}`;
 const areaCount=areaReference?.current.total??areaReference?.current.confirmed??null;
 const changes=leading.map(item=>destinationDelta(item.flights,priorCounts?.get(item.country),lang));
 const priorLabel=row('전일 대비','vs prior day','较前日','前日比')[lang];
 const missingPrior=row('전일 비교 자료 없음','Prior-day data unavailable','暂无前日对比数据','前日比較データなし')[lang];
 const routeLines=(limit:number):ShareDocument['lines']=>{
 const rates=changes.slice(0,limit);
 return [
  {kind:'heading',text:copy.destinations[lang]+(rates.some(Boolean)?' · '+priorLabel:'')},
  ...leading.slice(0,limit).map((item,i)=>({kind:'item' as const,text:`${destinationName(item.country,lang)} ${format(item.flights)}${copy.flights[lang]}`+
   (changes[i]?' · '+changes[i]:rates.some(Boolean)?' · —':'')})),
  ...(leading.length&&!rates.every(Boolean)&&!preview?[{kind:'note' as const,text:(rates.some(Boolean)?'— ':'')+missingPrior}]:[]),
  ...(destinations&&!destinations.complete?[{kind:'note' as const,text:copy.destinationPartial[lang]}]:[]),
  ...(destinations?.unknown?[{kind:'note' as const,text:`${copy.destinationUnknown[lang]} ${format(destinations.unknown)}${copy.flights[lang]}`}]:[]),
  {kind:'note',text:copy.destinationBasis[lang]},
 ];
 };
 const destinationRows=routeLines(6);
 const comparisonRows:ShareDocument['lines']=current?.comparisonEligible?[
  {kind:'heading',text:copy.compare[lang]},
  ...([['week',copy.week[lang]],['month',result?.comparisons.month.status==='PARTIAL'?copy.partialMonthLabel[lang]:copy.month[lang]]] as const).map(([key,label])=>{const comp=result?.comparisons[key];return {kind:'item' as const,text:`${label}: ${comp?.delta!==null&&comp?.delta!==undefined&&comp.baseline!==null?`${comp.delta>0?'+':comp.delta<0?'△ ':''}${format(Math.abs(comp.delta))}${copy.flights[lang]}${comp.percent!==null?` (${formatChangeRate(comp.percent)})`:''} · ${copy.baseline[lang]} ${format(comp.baseline)}${copy.flights[lang]} · ${comp.start}${key==='month'?`–${comp.end} · ${copy.included[lang]} ${comp.includedDates.length}/${comp.expectedDays}${copy.days[lang]}`:''}`:reasonText(comp?.reason,lang)}`};}),
 ]:[];
 const actionRows:ShareDocument['lines']=[
  {kind:'heading',text:copy.prepare[lang]},...actions.map(action=>({kind:'item' as const,text:`${action.title}: ${action.summary}`})),
  {kind:'note',text:copy.preparationBasis[lang]},
 ];
 const doc:ShareDocument={title:`KORETAIL · ${copy.title[lang]}`,lines:[
  ...(preview?[{kind:'note' as const,text:copy.sample[lang]}]:[]),
  {kind:'text',text:`${day} · ${condition}`},
  {kind:'note',text:mainScope},
  {kind:'item',text:count===null?copy.unavailable[lang]:`${current?.total!==null?copy.current[lang]:copy.confirmed[lang]} ${format(count)}${copy.flights[lang]}`},
  ...(peak?[{kind:'item' as const,text:`${copy.peak[lang]} ${time(peak.startAt)}–${time(peak.endAt)} · ${peak.count}${copy.flights[lang]}`}]:[]),
  ...(current?.status==='PARTIAL'?[{kind:'note' as const,text:detailNote?`${partialNote} · ${detailNote}`:partialNote}]:[]),
  ...(lastUnchanged?[{kind:'note' as const,text:copy.unchanged[lang]}]:[]),
  ...destinationRows,...comparisonRows,...actionRows,
  ...(savedNote?[{kind:'note' as const,text:savedNote}]:[]),
  ...sourceLines(kstMinute(current?.retrievedAt),kstMinute(current?.checkedAt),lang),
  {kind:'note',text:copy.limits[lang]},{kind:'note',text:copy.savedCopy[lang]},
  ...(preview?[]:[briefingLink(lang)]),
 ]};
 const handoff=preview?undefined:handoffDocument(day,preferences.terminal,current?.retrievedAt??null,upcoming,lang);
 const quickRoutes=routeLines(3);
 const week=result?.comparisons.week;
 const overview:ShareDocument['lines']=[
  {kind:'heading',text:'근무 시간대 출발편',paragraph:true},
  {kind:'item',text:preferences.terminal+(current?.total==null?' 확인된 편수 ':' 출발 예정 ')+(count===null?'확인 중':format(count)+'편')},
  ...(preferences.side&&areaCount!==null?[{kind:'item' as const,text:(preferences.side==='WEST'?'서편·중앙':'동편·중앙')+(areaReference?.current.status==='PARTIAL'?' 확인된 편수 ':' 배정 ')+format(areaCount)+'편'}]:[]),
  ...(week?.delta!=null&&week.baseline!=null?[{kind:'item' as const,text:comparisonRows[1].text}]:[]),
 ];
 if(lang!=='ko'&&handoff&&leading.length)handoff.lines.splice(2,0,...quickRoutes);
 const sections=lang==='ko'&&handoff?shiftReportSections(day,preferences.terminal,current?.retrievedAt??null,upcoming):null;
 const facts:ReportFacts|undefined=sections?{
  scope:[day,preferences.terminal,preferences.side??'all'].join('/'),
  date:sections.date,
  groups:{
   upcoming:sections.upcoming,
   volume:count===null?[]:[{kind:'item',text:(current?.total==null?'근무 중 확인된 출발편 ':preferences.terminal+' 전체 출발 예정 ')+format(count)+'편'}],
   peak:peak?[{kind:'item',text:'출발편이 가장 많은 시간 '+time(peak.startAt)+'–'+time(peak.endAt)+' · '+peak.count+'편'+(peak.ties>1?' (공동 최다)':'')}]:[],
   destinations:leading.length?destinationRows:[],comparison:comparisonRows,actions:actionRows,
   hours:[{kind:'text',text:condition}],link:sections.link,
  },
  basis:[...sections.basis,{kind:'note',text:copy.limits.ko}],
  warning:savedNote?[{kind:'note',text:savedNote}]:current?.status==='PARTIAL'?[{kind:'note',text:current.total===null?'일부 자료만 확인돼 전체 편수와 최다 시간은 미집계':partialNote},...(detailNote?[{kind:'note' as const,text:detailNote}]:[])]:[]
 }:undefined;
 return <section className="shift-briefing" lang={lang} aria-labelledby={`${id}-title`} data-testid="shift-briefing" data-configured={configured}>
  <div className="shift-heading"><h2 id={`${id}-title`} data-heading="section" className="shift-title"><span className="heading-marker" aria-hidden="true"/>{copy.title[lang]}</h2>{configured&&<button type="button" className="shift-edit" onClick={()=>{setEditing(value=>!value);setSaved(false);}} aria-expanded={editing}>{editing?copy.cancel[lang]:copy.edit[lang]}</button>}</div>
  {!editing&&switchTerminal}
  {!editing&&upcoming&&<UpcomingDepartures data={upcoming}/>}
  {!configured&&!upcoming&&<p className="shift-intro">{copy.intro[lang]}</p>}
  {(!configured||editing)&&<ShiftSettings chooseTerminal={chooseTerminal} key={`${configured}:${editing}:${condition}`} lang={lang} preferences={preferences} industry={industry} configured={configured} preview={preview} onSave={(next,nextIndustry,slot)=>{onSave(next,nextIndustry,slot);setEditing(false);setSaved(true);}} onCancel={()=>setEditing(false)}/>}
  {saved&&<p className="shift-save-status" role="status">{storageFailed?copy.failed[lang]:copy.saved[lang]}</p>}
  {storageFailed&&!saved&&<p className="shift-save-status" role="status">{copy.failed[lang]}</p>}
  {!configured&&resources}
  {configured&&<>
   <div className="shift-scope" data-testid="shift-scope"><p>{shortDay(day)} · {temporary?'이번에만 보는 터미널':storageFailed&&lang==='ko'?'이번 방문의 근무 기준':copy.savedBasis[lang]}</p><p><strong className={`shift-terminal shift-terminal-${preferences.terminal}`}>{preferences.terminal}</strong><span>{preferences.side==='WEST'?copy.west[lang]:preferences.side==='EAST'?copy.east[lang]:copy.unspecified[lang]}</span><b>{hoursText(preferences,lang)}</b><span>{industry?industryLabels[industry][lang]:copy.unselected[lang]}</span></p></div>
   {!editing&&tomorrowAction}
   {lastUnchanged?<p className="shift-unchanged" role="status"><strong>{copy.unchanged[lang]}</strong><small>{copy.checked[lang]} {time(previousCheck?.checkedAt)} KST</small></p>:result?.status==='NO_CHANGE'?<p className="shift-unchanged">{copy.comparisonSame[lang]}</p>:null}
   <div className="shift-data">
    <div className="shift-current">
     <h3>{current?.status==='PARTIAL'&&current.total===null?copy.confirmed[lang]:copy.current[lang]} · {preferences.terminal} {copy.all[lang]}</h3>
     <p ref={resultRef} className="shift-count" data-testid="shift-count" data-empty={count===null}>{count===null?<span className="shift-no-value">{current?.status==='LOADING'||!result?copy.loading[lang]:copy.unavailable[lang]}</span>:<><strong>{format(count)}</strong><span>{copy.flights[lang]}</span></>}</p>
     <small>{copy.scheduled[lang]}{preferences.terminal==='T1'?` · ${copy.t1[lang]}`:''}</small>
     {preferences.side&&<p className="shift-data-note" data-testid="shift-area-inline">{preferences.side==='WEST'?copy.westArea[lang]:copy.eastArea[lang]} · {areaCount===null?areaReference?.current.status==='LOADING'?copy.loading[lang]:copy.unavailable[lang]:<>{areaReference?.current.status==='PARTIAL'?copy.confirmed[lang]:copy.current[lang]} <b>{format(areaCount)}{copy.flights[lang]}</b></>}</p>}
     {savedNote&&<p className="shift-data-note" data-testid="shift-retained">{savedNote}</p>}
     {current?.status==='PARTIAL'&&<p className="shift-data-note" data-testid="shift-coverage-note">{partialNote}{detailNote&&<> · {detailNote}</>}{current.total===null&&current.unknownBuilding>0&&<> {copy.unplaced[lang]} <b>{current.unknownBuilding}{copy.flights[lang]}</b></>}</p>}
     {current?.reason==='UNSUPPORTED_OVERNIGHT'&&<p className="shift-data-note">{copy.overnight[lang]}</p>}
     {peak&&<div className="shift-peak"><p>{copy.peak[lang]}</p><strong><span>{time(peak.startAt)}–{time(peak.endAt)}</span><span className="shift-peak-count">· {peak.count}{copy.flights[lang]}</span></strong>{peak.ties>1&&<small>{copy.tie[lang]}</small>}</div>}
    </div>
    {retrying
     ? <p className="shift-data-note" role="status">{copy.retrying[lang]}</p>
     : <div className="shift-comparisons"><h3>{copy.compare[lang]}</h3>{result?<div className="shift-comparison-pair"><ComparisonLine comparison={result.comparisons.week} lang={lang}/><ComparisonLine comparison={result.comparisons.month} lang={lang}/></div>:<p className="shift-data-note">{copy.loading[lang]}</p>}</div>}
   </div>
   <section className="shift-destinations" aria-labelledby={`${id}-destinations`} data-testid="shift-destinations">
    <div className="shift-section-heading"><h3 id={`${id}-destinations`}>{copy.destinations[lang]}</h3>{leading.length===6&&<small>{copy.topSix[lang]}</small>}</div>
    {leading.length?<ul>{leading.map(item=><li key={item.country}><span className="shift-destination-name"><CountryFlag code={item.country} size={18}/><span>{destinationName(item.country,lang)}</span></span>{lang==='ko'&&count!==null&&count>0&&<span className="shift-share-track" aria-hidden="true"><i style={{width:Math.min(100,item.flights/count*100)+'%'}}/></span>}<strong>{format(item.flights)}<small>{copy.flights[lang]}</small></strong></li>)}</ul>:<p className="shift-data-note">{destinationFallback}</p>}
    <p className="shift-destination-note">{copy.destinationBasis[lang]}</p>
    {destinations&&!destinations.complete&&<p className="shift-data-note">{copy.destinationPartial[lang]}{destinations.unknown>0&&<> · {copy.destinationUnknown[lang]} {format(destinations.unknown)}{copy.flights[lang]}</>}</p>}
   </section>
   <section className="shift-preparation" aria-labelledby={`${id}-prepare`} data-testid="shift-preparation">
    <div className="shift-section-heading"><h3 id={`${id}-prepare`}>{copy.prepare[lang]}</h3><small>{copy.preparationHint[lang]}</small></div>
    <div className="shift-store-checks">{actions.map(action=><details className="shift-store-check" key={action.id} data-testid={`shift-store-check-${action.id}`}>
     <summary><span><strong>{action.title}</strong><span>{action.summary}</span></span></summary>
     <ol>{action.details.map(step=><li key={step}>{step}</li>)}</ol>
    </details>)}</div>
    <p className="shift-preparation-basis">{copy.preparationBasis[lang]}</p>
   </section>
   {resources}
   <details className="shift-details" data-testid="shift-details"><summary>{copy.details[lang]}</summary><div className="shift-details-content">
    {preferences.side&&<section><h3>{copy.areaReference[lang]}</h3><p>{preferences.terminal} · {preferences.side==='WEST'?copy.westArea[lang]:copy.eastArea[lang]} · {hoursText(preferences,lang)}</p><p>{areaCount===null?copy.unavailable[lang]:`${areaReference?.current.status==='PARTIAL'?copy.confirmed[lang]:copy.current[lang]} ${format(areaCount)}${copy.flights[lang]}`}</p><p>{copy.sideLimits[lang]}</p></section>}
    <section><h3>{copy.allDestinations[lang]}</h3>{destinations?.countries.length?<ul>{destinations.countries.map(item=><li key={item.country}>{destinationName(item.country,lang)} <b>{format(item.flights)}{copy.flights[lang]}</b></li>)}</ul>:<p>{destinationFallback}</p>}{destinations?.unknown? <p>{copy.destinationUnknown[lang]} {format(destinations.unknown)}{copy.flights[lang]}</p>:null}<p>{copy.destinationBasis[lang]}</p></section>
    {result&&<section><h3>{copy.basis[lang]}</h3><p>{day} · {mainScope}</p><ComparisonLine comparison={result.comparisons.week} lang={lang} showBasis/><ComparisonLine comparison={result.comparisons.month} lang={lang} showBasis/><p>{copy.boundary[lang]}</p>{result.comparisons.month.status==='PARTIAL'&&<p>{copy.partialMonth[lang]}</p>}{[result.comparisons.week.reason,result.comparisons.month.reason].includes('UNSUPPORTED_MINUTE_HISTORY')&&<p>{copy.minutes[lang]}</p>}{[result.comparisons.week.reason,result.comparisons.month.reason].includes('MINUTE_HISTORY_MISSING')&&<p>{copy.minuteBasis[lang]}</p>}</section>}
    <p>{copy.limits[lang]}</p>
   </div></details>
   <p className="shift-source-line">{lang==='ko'?'인천국제공항공사 · 운항 자료 수집':copy.source[lang]} {stamp(current?.retrievedAt)} KST{current?.checkedAt&&current.checkedAt!==current.retrievedAt?' · '+copy.checked[lang]+' '+stamp(current.checkedAt)+' KST':''}</p>
   {count!==null&&<PrepShare key={day+condition} compact shift={!preview} lang={lang} doc={doc}
     handoff={handoff} overview={overview} quickRoutes={leading.length?quickRoutes:[]} facts={facts} fileName={`koretail-shift-${day}-${preferences.terminal}.png`} analytics={{language:lang,location:'airport',terminal:preferences.terminal}}/>}
   {businessHref&&<a className="shift-detail-link" href={businessHref}>{copy.more[lang]} ↗</a>}
  </>}
  {!preview&&<ShiftUsage lang={lang} configured={configured} state={current?.status??'LOADING'} numeric={count!==null} resultRef={resultRef} scope={day+'|'+condition+'|'+count}/>}
 </section>;
}

const CHECK_KEY='koretail-shift-check-v1';
interface ShiftCheck {key:string;signature:string;checkedAt:string}
function readChecks():ShiftCheck[]{try{const value:unknown=JSON.parse(localStorage.getItem(CHECK_KEY)??'[]');return Array.isArray(value)?value.filter((entry):entry is ShiftCheck=>Boolean(entry&&typeof entry==='object'&&typeof entry.key==='string'&&typeof entry.signature==='string'&&Number.isFinite(Date.parse(entry.checkedAt)))).slice(-20):[];}catch{return [];}}
function usePreviousCheck(key:string,signature:string|null){
 const previous=useRef<{key:string;value:ShiftCheck|null}|null>(null);
 const [loaded,setLoaded]=useState<{key:string;value:ShiftCheck|null}|null>(null);
 useEffect(()=>{if(!signature)return;const checks=readChecks();if(previous.current?.key!==key){const value=checks.find(entry=>entry.key===key)??null;previous.current={key,value};setLoaded({key,value});}try{localStorage.setItem(CHECK_KEY,JSON.stringify([...checks.filter(entry=>entry.key!==key),{key,signature,checkedAt:new Date().toISOString()}].slice(-20)));}catch{/* Optional comparison is device-only. */}},[key,signature]);
 return loaded?.key===key&&loaded.value?{unchanged:loaded.value.signature===signature,checkedAt:loaded.value.checkedAt}:null;
}

const tomorrowCopy={
 ko:{title:'내일 근무 브리핑',high:'예상 출국객 최다',low:'예상 출국객 최소',pending:'예보 확인 중',empty:'비교할 공식 예보 없음',people:'명',basis:'공식 예상 출국객 · 근무 안의 1시간 단위 · 매장 방문객 예측 아님',action:'예상 출국객이 적은 시간에 재고를 확인하고 진열을 정리하세요'},
 en:{title:'Tomorrow’s shift briefing',high:'Most expected departures',low:'Fewest expected departures',pending:'Checking forecast',empty:'No comparable official forecast',people:' people',basis:'Official departures forecast · whole hours within shift · not a store visitor forecast',action:'Plan stock checks and display tidying when fewer passengers are expected'},
 zh:{title:'明日工作简报',high:'预计出境人数最多',low:'预计出境人数最少',pending:'正在确认预报',empty:'暂无可比较的官方预报',people:'人',basis:'官方出境旅客预测 · 班次内的整小时 · 非门店客流预测',action:'请在预计出境人数较少的时段安排检查库存和整理陈列'},
 ja:{title:'明日の勤務ブリーフィング',high:'予想出国者数が最多',low:'予想出国者数が最少',pending:'予報を確認中',empty:'比較できる公式予報なし',people:'人',basis:'公式の出国者数予報・勤務内の1時間単位・店舗来客数予測ではありません',action:'予想出国者数の少ない時間帯に在庫確認と陳列の整理を準備してください'},
} satisfies Record<Lang,Record<string,string>>;

function TomorrowShiftBriefing({lang,day,terminal,hours,nowIso,ownsSelectedDate,selectedSummary}:{lang:Lang;day:string;terminal:PrepTerminal;hours:BusinessHours;nowIso:string;ownsSelectedDate:boolean;selectedSummary?:LiveSummary|null}){
 const fetched=useTomorrowShiftSummary(ownsSelectedDate?null:day);
 const summary=ownsSelectedDate?selectedSummary:fetched;
 const result=forecastForTomorrowShift(day,terminal,hours,summary,nowIso);
 const text=tomorrowCopy[lang], id=useId();
 return <section className="shift-briefing" lang={lang} aria-labelledby={id} data-testid="tomorrow-shift-briefing">
  <h2 id={id} className="shift-title" data-heading="section"><span className="heading-marker" aria-hidden="true"/>{text.title}</h2>
  <div className="shift-scope"><p>{shortDay(day)}</p><p><strong className={`shift-terminal shift-terminal-${terminal}`}>{terminal}</strong><b>{hours.open}–{hours.close} KST</b></p></div>
  {result?<><div className="shift-data">{([[text.high,result.busiest],[text.low,result.quietest]] as const).map(([label,bands])=><div className="shift-peak" key={label}><p>{label}</p><strong>{bands.map(band=><span key={band.targetStartAt}>{time(band.targetStartAt)}–{time(band.targetEndAt)}</span>)}<span className="shift-peak-count">· {bands[0].expectedPassengers.toLocaleString(lang)}{text.people}</span></strong></div>)}</div><p className="shift-source-line"><a href="https://www.airport.kr/ap_ko/884/subview.do" target="_blank" rel="noopener noreferrer">{text.basis} ↗</a></p><p className="shift-data-note">{text.action}</p></>:<p className="shift-data-note" role="status">{summary===undefined?text.pending:text.empty}</p>}
 </section>;
}

export default function ShiftBriefing({lang,day,resources,onDateChange,industry,onIndustryChange,selectedSummary,preferredTerminal='all',flights,weekReference,nowIso}:{resources?:ReactNode;onDateChange?:(day:string)=>void;lang:Lang;day:string;industry:IndustryId|null;onIndustryChange:(id:IndustryId|null)=>void;preferredTerminal?:'T1'|'T2'|'all';selectedSummary?:LiveSummary|null;flights:FlightsPayload|null|undefined;weekReference?:GlanceWeekReference|null;nowIso:string}){
 const stored=useBusinessPreferences(),configured=stored.saved&&stored.preferences.place==='airport';
 const [slotFailed,setSlotFailed]=useState(false);
 const [visit,setVisit]=useState<string|null>(null);
 const visitKey=stored.preferences.terminal+'-'+preferredTerminal;
 const {preferences,terminal,temporary,conflict}=resolveShiftView(stored.preferences,configured,preferredTerminal,visit===visitKey&&lang==='ko');
 const switchTerminal=lang==='ko'&&conflict?<div className="shift-visit">
  <p>{temporary?'저장한 시간으로 '+terminal+' 전체를 보고 있어요.':'지금은 내 설정 '+stored.preferences.terminal+' 기준이에요.'}</p>
  <button type="button" className="shift-edit" onClick={()=>setVisit(temporary?null:visitKey)}>{temporary?'내 설정 '+stored.preferences.terminal+'로 돌아가기':preferredTerminal+'로만 보기'}</button>
 </div>:null;
 const upcoming=useMemo(()=>lang==='ko'&&stored.ready?buildShiftWindow({day,nowIso,terminal,side:preferences.side??null,hours:preferences.hours,flights,weekReference}):null,
  [lang,stored.ready,day,nowIso,terminal,preferences.side,preferences.hours,flights,weekReference]);
 const history=useAirportHistory(configured&&day?day:null);
 const rows=history?.status==='OK'?history.payload.history:history===undefined?undefined:null;
 const result=useMemo(()=>configured&&day?buildShiftBriefing({day,nowIso,terminal:preferences.terminal,side:null,hours:preferences.hours,flights,history:rows,weekReference}):null,[configured,day,nowIso,preferences.terminal,preferences.hours,flights,rows,weekReference]);
 const [priorPayload,setPriorPayload]=useState<FlightsPayload>();
 const priorDay=configured&&result?.current.destinations?.complete?shiftKstDay(day,-1):null;
 const observations=history?.status==='OK'?history.payload.countryDaysByTerminal?.[preferences.terminal]:undefined;
 const leadingCodes=result?.current.destinations?.countries.slice(0,6).map(item=>item.country)??[];
 const priorCounts=priorDay?previousDestinations({day:priorDay,nowIso,terminal:preferences.terminal,side:null,hours:preferences.hours,
   flights:priorPayload?.serviceDateKst===priorDay?priorPayload:null,history:rows},leadingCodes,observations):undefined;
 const needPrior=priorDay&&rows?.some(row=>row[preferences.terminal].day===priorDay)&&leadingCodes.some(code=>!priorCounts?.has(code))?priorDay:null;
 useEffect(()=>{
  if(!needPrior)return;
  let live=true;
  void loadFlights(needPrior).then(data=>{if(live&&data.status==='OK')setPriorPayload(data.payload);});
  return ()=>{live=false;};
 },[needPrior]);
 const areaReference=useMemo(()=>configured&&day&&preferences.side?buildShiftBriefing({day,nowIso,terminal:preferences.terminal,side:preferences.side,hours:preferences.hours,flights,history:rows,weekReference}):null,[configured,day,nowIso,preferences.terminal,preferences.side,preferences.hours,flights,rows,weekReference]);
 const checkKey=`${day}:${preferences.terminal}:${preferences.side??'all'}:${preferences.hours?.open??'day'}:${preferences.hours?.close??'day'}:${industry??''}`;
 const signature=result?.current.status==='READY'?`${shiftBriefingSignature(result)}:${areaReference?shiftBriefingSignature(areaReference):''}`:null;
 const previousCheck=usePreviousCheck(checkKey,temporary?null:signature);
 if(!stored.ready)return <section className="shift-briefing" aria-label={copy.title[lang]}><h2 data-heading="section" className="shift-title"><span className="heading-marker" aria-hidden="true"/>{copy.title[lang]}</h2><p className="shift-data-note">{copy.loadingSettings[lang]}</p></section>;
 const tomorrow=nowIso.startsWith('1970-')?null:tomorrowKst(nowIso);
 const tomorrowAction=lang==='ko'&&configured&&!temporary&&onDateChange&&tomorrow&&day===kstDayOf(nowIso)
   ?<button type="button" className="shift-edit shift-repeat" onClick={()=>onDateChange(tomorrow)}>내일도 같은 시간으로 보기</button>:null;
 return <>{slotFailed&&<p role="status">시간대 이름은 이 탭에서만 기억합니다.</p>}<ShiftBriefingView priorCounts={priorCounts} chooseTerminal={lang==='ko'&&!configured&&terminal==='all'} tomorrowAction={tomorrowAction} resources={resources} upcoming={upcoming} switchTerminal={switchTerminal} temporary={temporary} lang={lang} day={day} preferences={preferences} industry={configured?industry:null} configured={configured} result={result} areaReference={areaReference} previousCheck={previousCheck} storageFailed={stored.storageFailed} businessHref={shareLink(siteOrigin,lang,day,{kind:'airport',terminal:preferences.terminal,side:preferences.side})} onSave={(next,nextIndustry,slot)=>{
   setVisit(null);
   const persisted=saveBusinessPreferences(next);
   const slotSaved=!slot||!next.hours||writeSlot(slot,next.hours);
   if(slotSaved&&slot&&next.hours){
    try{
     const key='koretail-commute-v1',old=JSON.parse(localStorage.getItem(key)||'{}');
     const minutes=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
     const start=minutes(next.hours.open),end=minutes(next.hours.close);
     if(start<end)localStorage.setItem(key,JSON.stringify({...old,start,end}));
    }catch{/* Settings are still usable without storage. */}
   }
   setSlotFailed(!slotSaved);
   onIndustryChange(nextIndustry);
   trackPersonalEvent(persisted&&slotSaved?'shift_saved':'shift_save_failed',{language:lang});
  }}/>{configured&&preferences.hours&&tomorrow&&<TomorrowShiftBriefing lang={lang} day={tomorrow} terminal={preferences.terminal} hours={preferences.hours} nowIso={nowIso} ownsSelectedDate={day===tomorrow} selectedSummary={selectedSummary}/>}</>;
}
