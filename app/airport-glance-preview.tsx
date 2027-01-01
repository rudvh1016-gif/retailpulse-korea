'use client';
import {trackAction} from '../lib/personal-analytics';
import {terminalActions} from '../lib/feature-catalog';
import {HolidayFlights} from './airport-focus-data';
import {isLongWait} from '../lib/airport-queue-representatives';
import {CountryFlag} from './airport-country-flag';
import {GateDisclosure} from './gate-picker';
import {currentCountryComparison,type CountryDayChange} from '../lib/glance-current-country-comparison';
import type {ComparisonBasis} from '../lib/comparison-basis';
import {chineseText} from '../lib/chinese-ui';
import {useContext,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {deviceAirportScope,saveAirportScope} from '../lib/airport-scope-preference';
import {useChoiceMotion} from './use-choice-motion';
import type {Lang} from './retailpulse-data';
import {useLiveSummary} from './live-summary';
import {primeClose} from './airport-close';
import {DepartureOverview} from './departure-overview';
import {HomeCheckpointDetails} from './home-checkpoint-waits';
import {createPortal} from 'react-dom';
import {GlanceStage} from './glance-slots';
import {loadFlights,useFlights} from './flights-client';
import {primePreparedMonth,usePreparedMonth} from './use-prepared-month';
import {usePresentationClock} from './presentation-clock';
import {airportMonthPeriodLabel} from '../lib/airport-month-labels';
import {ChangeRate,CountChange} from './change-rate';
import {glanceComparableCountries,glanceCountryDeclines,glanceDestinationIncrease,glanceFutureWindow,glanceFlights,glanceDayComparison,glanceCountryRanking,glanceLongestWait,glanceUpcoming,sameDailyChange,type GlanceScope} from '../lib/airport-glance';
import {mainBuildingMonth} from '../lib/airport-monthly-building';
import {previousFlightMonth,type AirportMonthlyRollups} from '../lib/airport-monthly-metrics';
import {selectedZoneShares} from '../lib/airport-zone-shares';
import {kstDayOf} from '../lib/kst';
import {passengerReferenceSum,tomorrowTransferStatus,transferForecastTotal} from '../lib/passenger-reference-sum';
import type {PassengerReferenceMonth,ReferenceScope} from '../lib/passenger-reference-month';
import {passengerCopy as passengerReferenceCopy} from '../lib/passenger-copy';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import AirportStaffBriefing from './airport-staff-briefing';
import type {EventFlightContext} from '../lib/event-country-flights';
import {glanceCardFlightSnapshot,type GlanceWeekReference} from '../lib/glance-week-comparison';
import type {IndustryId} from '../lib/industry-ids';
import {GlanceIcon} from './glance-icons';
import './airport-glance-preview.css';
import './t2-integration.css';
import './airport-close.css';
import './close-window.css';
interface MonthReply{status:string;month:string;data:AirportMonthlyRollups|null;calculatedAt:string|null}
/** On a page that opens on the glance, the two reads the glance makes once the summary names the day
 * (that day's flights and its month records) start while the page's scripts are still arriving,
 * instead of after hydration. The day is the page's ?date= or else the device's KST day, which is
 * the day the undated summary names; if the summary names another day the hooks simply ask for that
 * one as before. Both reads go through the hooks' own loaders, so nothing from them is shown unless
 * the summary names the same day, and the API calls are the ones the hooks would have made. */
function startGlanceReads(){
 const [,locale,slug,...rest]=window.location.pathname.split('/');
 if(!['ko','en','zh','ja'].includes(locale)||rest.length>0||(slug&&slug!=='airport-glance'))return;
 const requested=new URLSearchParams(window.location.search).get('date');
 const day=requested&&/^\d{4}-\d{2}-\d{2}$/.test(requested)?requested:kstDayOf(new Date(Date.now()).toISOString());
 void loadFlights(day);
 if(locale==='ko'&&day===kstDayOf(new Date().toISOString()))primeClose();
 primePreparedMonth(`/api/live/airport-months?month=${encodeURIComponent(day.slice(0,7))}`);
}
if(typeof window!=='undefined')startGlanceReads();
const copy={
 ko:{title:'인천공항 한눈에',detail:'공항 상세',preview:'공개 반영 전 미리보기',all:'전체',today:'오늘',date:'날짜',total:'선택일 출발편',now:'현재 시간대',unit:'편',hourly:'시간대별 출발편',country:'목적지 국가별 출발편 신장률',basis:'실제 포함일 일평균 기준 · 하루 평균 증감 편수 순 · 비교 불가 제외',previous:'전월',current:'선택월',change:'증감',news:'관세·면세 뉴스',newsNote:'공식 출처와 발표 시각 확인',loading:'자료 확인 중…',missing:'확인 가능한 자료가 없습니다.',partial:'일부 기록입니다. 전체 합계로 표시하지 않습니다.',art:'승인된 공항 그림 연결 대기',concept:'개념도 · 공식 좌표 아님',west:'서편',center:'중앙',east:'동편',unknown:'위치 미확인',concourse:'탑승동',selected:'선택 시간',collected:'항공편 자료 수집',monthTime:'월별 집계 시각',scope:'구역 비율은 각 건물 전체 출발편 기준이며 위치 미확인도 포함합니다.',rank:'신장률 상위 5개',wait:'대기 관측은 출국장별 상세에서 확인',scheduled:'출발 예정시각 기준 · 편수는 승객 수·실제 운항 실적이 아닙니다.'},
 en:{title:'Airport at a glance',detail:'Airport details',preview:'Preview before publication',all:'All',today:'Today',date:'Date',total:'Selected-day departures',now:'Current hour',unit:'flights',hourly:'Departures by hour',country:'Departure growth by destination country',basis:'Included-day daily means · ranked by change in flights per day · not comparable excluded',previous:'Previous',current:'Selected',change:'Change',news:'Customs & Duty-Free News',newsNote:'Official sources and publication times',loading:'Checking data…',missing:'No verified data available.',partial:'Partial records; no complete total shown.',art:'Approved airport artwork pending',concept:'Concept layout · not official coordinates',west:'West',center:'Centre',east:'East',unknown:'Unverified',concourse:'Concourse',selected:'Selected hour',collected:'Flights collected',monthTime:'Monthly calculation',scope:'Zone shares use each building’s total departures, including unverified locations.',rank:'Top 5 change rates',wait:'See queue observations by checkpoint in details',scheduled:'Scheduled departure times · flights are not people or certified actual operations.'},
 zh:{title:'机场一览',detail:'机场详情',preview:'公开前预览',all:'全部',today:'今天',date:'日期',total:'所选日期出发航班',now:'当前时段',unit:'班',hourly:'各时段出发航班',country:'目的地国家出发航班增长率',basis:'按实际计入日期的日均计算 · 按日均增减班次排序 · 排除无法比较的数据',previous:'上月',current:'所选月份',change:'增减',news:'海关·免税新闻',newsNote:'查看官方来源与发布时间',loading:'正在核实数据…',missing:'暂无可核实的数据。',partial:'记录不完整，不显示完整总数。',art:'等待连接已批准的机场图像',concept:'布局示意图 · 非官方坐标',west:'西侧',center:'中央',east:'东侧',unknown:'位置未确认',concourse:'卫星厅',selected:'所选时段',collected:'航班数据采集',monthTime:'月度汇总时间',scope:'区域比例以各建筑全部出发航班为分母，包含位置未确认的航班。',rank:'增长率前5名',wait:'各出境检查区的排队观测请查看详情',scheduled:'以计划出发时间为准 · 航班数不等于人数或实际运行量。'},
 ja:{title:'空港ひと目で',detail:'空港詳細',preview:'公開前プレビュー',all:'すべて',today:'今日',date:'日付',total:'選択日の出発便',now:'現在の時間帯',unit:'便',hourly:'時間帯別の出発便',country:'目的地の国別・出発便増加率',basis:'実際に集計した日数の1日平均が基準 · 1日平均の増減便数順 · 比較不可を除外',previous:'前月',current:'選択月',change:'増減',news:'税関・免税ニュース',newsNote:'公式情報と発表日時を確認',loading:'データを確認中…',missing:'確認できるデータがありません。',partial:'一部の記録のため、全体の合計は表示しません。',art:'承認済み空港画像の接続待ち',concept:'配置の概念図 · 公式座標ではありません',west:'西側',center:'中央',east:'東側',unknown:'位置未確認',concourse:'搭乗棟',selected:'選択時間',collected:'便データ収集',monthTime:'月別集計時刻',scope:'各建物の全出発便を分母とし、位置未確認の便も含みます。',rank:'増加率上位5件',wait:'待ち時間の観測は出国場別の詳細で確認',scheduled:'出発予定時刻が基準 · 便数は人数や実際の運航実績ではありません。'},
} as const;
const destinationCopy={
 ko:{title:'목적지 국가별 출발편 비율',basis:'선택일 전체 출발편 기준 · 승객·항공사 국적 아님',more:'국가 전체 보기',unknown:'목적지 미정',domestic:'국내 목적지'},
 en:{title:'Departures by destination country',basis:'All selected-day departures · not passenger or airline nationality',more:'All countries',unknown:'Destination unknown',domestic:'Domestic destinations'},
 zh:{title:'目的地国家出发航班占比',basis:'所选日期全部出发航班 · 非旅客或航空公司国籍',more:'全部国家',unknown:'目的地未确认',domestic:'国内目的地'},
 ja:{title:'目的地の国別・出発便の割合',basis:'選択日の全出発便が基準 · 旅客・航空会社の国籍ではありません',more:'すべての国',unknown:'目的地未確認',domestic:'国内目的地'},
} as const;
const interfaceCopy={
 ko:{seoul:'서울',building:'건물 미정',country:'국가',mean:'일평균 · 편/일',perDay:'편/일',map:'공식 공항 지도',main:'주 메뉴',terminal:'터미널',summary:'요약',layout:'공항 배치',more:'공항 추가 정보',days:'포함일',dayUnit:'일'},
 en:{seoul:'Seoul',building:'Building unconfirmed',country:'Country',mean:'Daily mean · flights/day',perDay:' flights/day',map:'Official airport map',main:'Main',terminal:'Terminal',summary:'Summary',layout:'Airport layout',more:'More airport information',days:'Included dates',dayUnit:'days'},
 zh:{seoul:'首尔',building:'建筑未确认',country:'国家',mean:'日均 · 班/日',perDay:'班/日',map:'机场官方地图',main:'主菜单',terminal:'航站楼',summary:'摘要',layout:'机场布局',more:'更多机场信息',days:'计入日期',dayUnit:'天'},
 ja:{seoul:'ソウル',building:'建物未確認',country:'国',mean:'1日平均 · 便/日',perDay:'便/日',map:'空港公式地図',main:'メインメニュー',terminal:'ターミナル',summary:'概要',layout:'空港配置',more:'空港の詳細情報',days:'集計日数',dayUnit:'日'},
} as const;
// Reuse the reviewed assets already used by AirportZoneCountries; never guess a fallback flag.
const sculptedFlags=new Set(['CN','JP','US','VN']);
const flatFlags=new Set('AE AM AT AU BN CA CH CZ DE DK EG ES ET FI FR GB GE GU HK HU ID IN IT KG KH KZ LA LK MM MN MO MP MX MY NL NP NZ PH PL PT QA SG SS TH TM TR TW UZ'.split(' '));
const countryFlag=(country:string)=>sculptedFlags.has(country)?`/images/airport-flags/${country}.webp`:flatFlags.has(country)?`/images/airport-flags/fallback/${country.toLowerCase()}.svg`:null;
const insightCopy={
 ko:{wait:'지금 가장 긴 출국장 대기',waitBasis:'확인된 최신 관측 중',upcoming:'앞으로 출발편 집중 시간',upcomingBasis:'출발 예정 편수 · 승객 혼잡 아님',growth:'전월비 일평균 가장 늘어난 목적지',noGrowth:'비교 가능한 증가 없음',noUpcoming:'현재 이후 예정편 없음',unavailable:'확인 가능한 자료 없음',minute:'분',observed:'관측',waitShort:'대기',tie:'동률',shared:'T1 출국장 이용',growthTitle:'전월비 일평균 증가 Top 5',declineTitle:'전월비 일평균 감소 Top 5',noDecline:'비교 가능한 감소 없음'},
 en:{wait:'Longest current departure-hall wait',waitBasis:'Among fresh available observations',upcoming:'Busiest upcoming departure slot',upcomingBasis:'Scheduled flights · not passenger crowding',growth:'Largest daily-mean growth vs previous month',noGrowth:'No comparable increase',noUpcoming:'No remaining scheduled departures',unavailable:'No verified data',minute:'min',observed:'Observed',waitShort:'Wait',tie:'Tied',shared:'Uses T1 departure halls',growthTitle:'Daily-mean increase vs previous month · Top 5',declineTitle:'Daily-mean decrease vs previous month · Top 5',noDecline:'No comparable decrease'},
 zh:{wait:'当前最长出境厅等候',waitBasis:'在已确认的最新观测中',upcoming:'未来出发航班集中时段',upcomingBasis:'计划出发班次 · 不代表旅客拥挤',growth:'较上月日均增幅最大的目的地',noGrowth:'暂无可比较的增长',noUpcoming:'暂无当前之后的计划出发航班',unavailable:'暂无可核实资料',minute:'分',observed:'观测',waitShort:'等候',tie:'并列',shared:'使用T1出境厅',growthTitle:'较上月日均增加 · 前5名',declineTitle:'较上月日均减少 · 前5名',noDecline:'暂无可比较的减少'},
 ja:{wait:'現在最も長い出国場の待ち時間',waitBasis:'確認できる新しい観測の中で',upcoming:'今後の出発便が集中する時間帯',upcomingBasis:'出発予定便数 · 旅客の混雑ではありません',growth:'前月比で日平均が最も増えた目的地',noGrowth:'比較できる増加なし',noUpcoming:'現在以降の出発予定便なし',unavailable:'確認できる資料なし',minute:'分',observed:'観測',waitShort:'待ち',tie:'同順位',shared:'T1出国場を利用',growthTitle:'前月比の日平均増加 · 上位5件',declineTitle:'前月比の日平均減少 · 上位5件',noDecline:'比較できる減少なし'},
} as const;
const passengerCopy={
 ko:{transfer:'예상 환승객',transferBasis:'환승 보안검색 기준 · 도착일',today:'오늘 예상 출국객',selected:'선택일 예상 출국객',people:'명',basis:'인천공항 공식 일 예보',shared:'T1 공통(탑승동 포함)',collected:'수집',partial:'일 합계 자료 불완전'},
 en:{transfer:'Expected transfers',transferBasis:'Transfer security · arrival date',today:'Today’s expected departures',selected:'Selected-day expected departures',people:' people',basis:'Incheon official daily forecast',shared:'Shared T1 (incl. concourse)',collected:'Collected',partial:'Incomplete daily forecast'},
 zh:{transfer:'预计中转旅客',transferBasis:'中转安检口径 · 到达日',today:'今日预计出境旅客',selected:'所选日预计出境旅客',people:'人',basis:'仁川机场官方全天预测',shared:'T1共用（含登机楼）',collected:'采集',partial:'全天预测不完整'},
 ja:{transfer:'予想乗継客',transferBasis:'乗継保安検査基準・到着日',today:'今日の予想出国者数',selected:'選択日の予想出国者数',people:'人',basis:'仁川空港公式の一日予測',shared:'T1共通（搭乗棟含む）',collected:'取得',partial:'一日予測が不完全'},
} as const;
const flightFallbackCopy={
 ko:{title:'출국장 실시간 대기시간',action:'인천공항 공식 안내 보기',source:'인천국제공항',partial:'수집된 출발편 기준',destinations:'출발 목적지',seeDestinations:'목적지별 출발편 보기'},
 en:{title:'Live departure hall waits',action:'Open the official airport page',source:'Incheon International Airport',partial:'Based on collected departures',destinations:'Departure destinations',seeDestinations:'View departures by destination'},
 zh:{title:'出境厅实时等候时间',action:'查看机场官方页面',source:'仁川国际机场',partial:'基于已采集的出发航班',destinations:'出发目的地',seeDestinations:'查看各目的地航班'},
 ja:{title:'出国場のリアルタイム待ち時間',action:'空港の公式案内を見る',source:'仁川国際空港',partial:'収集済みの出発便に基づく',destinations:'出発便の目的地',seeDestinations:'目的地別の出発便を見る'},
} as const;
export interface GlanceOverviewContext {placement?:'hero'|'planning';exactFlightScan?:boolean;retainedFlightAt?:string;interruptedFlights?:{retrievedAt:string|null;referenceMean:number|null;referenceBasis?:string};comparisonPending?:boolean;weekPending?:boolean;weekReference?:GlanceWeekReference|null;eventFlights?:EventFlightContext;passengerBaseline?:PassengerReferenceMonth|null;selectedCountryChanges?:Array<{country:string;label:string;count:number;mean:number;delta:number;percent:number|null;month:string;days:number;basis?:string}>;day:string;scope:GlanceScope;flights:number|null;passengers:number|null;transferPassengers:number|null;tomorrowTransferStatus?:ReturnType<typeof tomorrowTransferStatus>;referenceSum:number|null;flightComparison:{mean:number;delta:number;percent:number}|null;flightBaseline:{mean:number;delta:number;percent:number|null;days:number;start:string;end:string;previous:boolean;basis?:string;evidence?:ComparisonBasis}|null}
export default function AirportGlancePreview({lang,artworkSrc=null,published=false,selectedDate=null,onDateChange,overviewHeading,overviewExtras,hideTitle=false,hideRepeatedFlightSummary=false,hideRepeatedPassengerSummary=false,artworkSrcSet,artworkSizes,artworkNote,onScopeChange,sharedWeekReference}:{lang:Lang;hideTitle?:boolean;artworkSrc?:string|null;published?:boolean;selectedDate?:string|null;onDateChange?:(date:string|null)=>void;overviewHeading?:(context:GlanceOverviewContext)=>ReactNode;overviewExtras?:ReactNode;hideRepeatedFlightSummary?:boolean;hideRepeatedPassengerSummary?:boolean;artworkSrcSet?:string;artworkSizes?:string;artworkNote?:string;industry?:IndustryId|null;onIndustryChange?:(id:IndustryId|null)=>void;onScopeChange?:(scope:GlanceScope)=>void;sharedWeekReference?:{reply?:{data:GlanceWeekReference|null}|null;pending:boolean}}){
 const c=copy[lang],ui=interfaceCopy[lang],dc=destinationCopy[lang],ic=insightCopy[lang];
 const stage=useContext(GlanceStage);
 const hasOverview=!!(published&&overviewHeading&&hideTitle);
 const compactHome=hasOverview&&lang==='ko';
 // Keep a single briefing in reading order, including after rotating a phone.
 const [phone,setPhone]=useState(false);
 useEffect(()=>{
  if(!compactHome)return;
  const media=window.matchMedia('(max-width: 600px)');
  const sync=()=>setPhone(media.matches);
  sync();
  media.addEventListener('change',sync);
  return ()=>media.removeEventListener('change',sync);
 },[compactHome]);
 const [futureHours,setFutureHours]=useState<1|3|6>(1);
 const [previewDate,setPreviewDate]=useState<string|null>(null),[scope,setScope]=useState<GlanceScope>('all');
 useEffect(()=>{
  const restore=()=>setScope(deviceAirportScope());
  restore();window.addEventListener('popstate',restore);
  return ()=>window.removeEventListener('popstate',restore);
 },[]);
 const chooseScope=(next:GlanceScope)=>{if(next!==scope)trackAction(terminalActions[next]);setScope(next);saveAirportScope(next);onScopeChange?.(next);};
 const motionRoot=useRef<HTMLElement>(null);
 useChoiceMotion(motionRoot,scope,'.glance-controls button[aria-pressed=true] .glance-selection-rule, .glance-building[data-selected=true] .glance-building-label',180);
 useChoiceMotion(motionRoot,String(futureHours),'.glance-zone-leaders, .glance-destination-growth',220);
 const date=published?selectedDate:previewDate;
 const setDate=(next:string|null)=>{
  if (next!==date) trackAction('date_change');
  if (published&&onDateChange) onDateChange(next); else setPreviewDate(next);
 };
 const summary=useLiveSummary(date),day=date??summary?.serviceDateKst??'';
 const loaded=useFlights(day||null),clock=usePresentationClock(summary?.generatedAt??'1970-01-01T00:00:00Z');
 const isToday=Number.isFinite(clock)&&kstDayOf(new Date(clock).toISOString())===day&&summary?.dayRelation==='TODAY';
 const month=day.slice(0,7),previousMonth=month?previousFlightMonth(month):'',monthRequest=usePreparedMonth<MonthReply>(month,`/api/live/airport-months?month=${encodeURIComponent(month)}`,month,day);
 const referenceMonth=usePreparedMonth<{status:string;month:string;data:Record<ReferenceScope,PassengerReferenceMonth>|null}>(previousMonth,`/api/live/passenger-reference?month=${encodeURIComponent(previousMonth)}`,overviewHeading?previousMonth:'',month);
 const payload=loaded?.status==='OK'?loaded.payload:null;
 // Recheck the stored scan witness when the already-shared flight read refreshes.
 const ownWeekReference=usePreparedMonth<{status:string;month:string;data:GlanceWeekReference|null}>(day,`/api/live/glance-week-reference?date=${encodeURIComponent(day)}`,!sharedWeekReference&&(overviewHeading||isToday)&&loaded!==undefined?month:'',`${day}:${payload?.generatedAt??''}:${payload?.basis??''}`);
 // Until the first summary and flight requests settle (always, in the server HTML) nothing is known yet:
 // the glance tiles below say "checking", never "no verified data" or a zero. The passenger tile waits on the summary alone.
 const settling=summary===undefined||(Boolean(day)&&loaded===undefined);
 const pendingText=settling?c.loading:null;
 const ready=Boolean(payload&&!payload.truncated&&(payload.retrievedAt||payload.flights.length));
 const data=useMemo(()=>ready&&payload?glanceFlights(day,payload.flights,scope):null,[ready,payload,day,scope]);
 const weekReference=sharedWeekReference??ownWeekReference;
 const rawWeekReference=weekReference.reply?.data;
 const safeWeekReference=rawWeekReference?.selectedFlightSnapshot&&payload?.basis!=='COLLECTED_FLIGHT_RECORDS'?{...rawWeekReference,selectedFlights:null,selectedFlightSnapshot:undefined}:rawWeekReference;
 // The overview and its comparisons share one verified current scan.
 // Retained lists, staffing and country metrics keep their existing basis.
 const detailHealth=summary?.sources?.find(source=>source.sourceId==='INCHEON_FLIGHT_DETAIL');
 const cardScan=overviewHeading&&isToday&&ready&&!summary?.clientRefresh&&payload?.truncated===false
  &&payload.basis==='COLLECTED_FLIGHT_RECORDS'&&payload.serviceDateKst===day
  &&detailHealth?.status==='LIVE'&&detailHealth.retrievedAt===safeWeekReference?.selectedCardSnapshot?.retrievedAt
  ?glanceCardFlightSnapshot(day,safeWeekReference,scope,new Date(clock).toISOString()):null;
 const saved=safeWeekReference?.retainedCardSnapshot;
 const retainedScan=overviewHeading&&isToday&&!settling&&detailHealth?.status==='ERROR'
  &&saved&&saved.retrievedAt===detailHealth.retrievedAt&&safeWeekReference&&!safeWeekReference.selectedCardSnapshot
  ?glanceCardFlightSnapshot(day,{...safeWeekReference,selectedCardSnapshot:saved},scope,new Date(clock).toISOString()):null;
 const interruptedFlights=Boolean(overviewHeading&&isToday&&!settling&&detailHealth?.status==='ERROR'
  &&!cardScan&&!safeWeekReference?.selectedFlights);
 const referenceOnly=interruptedFlights&&!retainedScan;
 const schedule=summary?.airport.scheduledBriefing;
 const heldSchedule=referenceOnly&&schedule?.serviceDateKst===day
  &&schedule.basis==='OFFICIAL_DEPARTURE_SCHEDULE'&&schedule.capped===false
  ?scope==='all'?{flights:schedule.ranking.all.totalFlights,retrievedAt:schedule.ranking.all.retrievedAt}
   :schedule.scheduled.find(row=>row.terminal===scope):null;
 const validHeldSchedule=heldSchedule&&Number.isSafeInteger(heldSchedule.flights)&&heldSchedule.flights>0&&heldSchedule.retrievedAt
  &&Number.isFinite(Date.parse(heldSchedule.retrievedAt))&&Date.parse(heldSchedule.retrievedAt)<=clock?heldSchedule:null;
 const cardTotal=cardScan?.total??retainedScan?.total??(interruptedFlights?validHeldSchedule?.flights??null:data?.total??null);
 const rejectedCardScan=isToday&&safeWeekReference?.selectedCardSnapshot&&!cardScan;
 const cardReference=cardScan?.reference??retainedScan?.reference??(rejectedCardScan?{...safeWeekReference,selectedFlights:null,selectedFlightSnapshot:undefined}:safeWeekReference);
 // An incomplete breakdown must not prevent the independent close report from mounting.
 const months=monthRequest.reply?.data?.months;
 const usableMonth=(key:string)=>Array.isArray(months)?months.find(row=>row?.month===key&&Array.isArray(row.includedDays)&&
  (scope==='T1'?['T1','CONCOURSE'] as const:[scope==='all'?'ALL':scope] as const).every(k=>{
   const part=row.scopes?.[k];
   return part&&Number.isFinite(part.total)&&part.destinationCountries;
  })):undefined;
 const storedCurrent=usableMonth(month),storedPrevious=usableMonth(previousMonth);
 const current=scope==='T1'?mainBuildingMonth(storedCurrent):storedCurrent,previous=scope==='T1'?mainBuildingMonth(storedPrevious):storedPrevious;
 const monthScope=scope==='all'?'ALL':scope;
 const monthlyComparable=glanceComparableCountries(current,previous,monthScope)>0;
 const currentRanking=isToday?currentCountryComparison(day,data,previous,scope,payload,safeWeekReference,new Date(clock).toISOString()):null;
 const monthlyFallback=Boolean(overviewHeading&&currentRanking?.status==='UNAVAILABLE'&&monthlyComparable
  &&!settling&&!weekReference.pending);
 const todayRanking=interruptedFlights||monthlyFallback?null:currentRanking;
 const ranking=todayRanking?todayRanking.rows.filter(row=>row.delta>0).sort((a,b)=>b.delta-a.delta||b.current-a.current||a.country.localeCompare(b.country)).slice(0,5):glanceCountryRanking(current,previous,monthScope);
 const declines=todayRanking?todayRanking.rows.filter(row=>row.delta<0).sort((a,b)=>a.delta-b.delta||b.previous-a.previous||a.country.localeCompare(b.country)).slice(0,5):glanceCountryDeclines(current,previous,monthScope);
 const comparable=todayRanking?todayRanking.status==='READY'&&(todayRanking.rows.length>0||(!todayRanking.unknownCurrent&&!todayRanking.unknownPrevious)):monthlyComparable,growth=ranking[0]??null;
 const useDestinationDetail=interruptedFlights&&!monthlyComparable;
 const rankCopy={ko:{collected:'수집',unavailable:'오늘 출발편의 비교 기준을 확인하지 못했습니다.',growth:'오늘 가장 늘어난 목적지',up:'오늘 출발편 증가 Top 5',down:'오늘 출발편 감소 Top 5',basis:'오늘 잠정 출발편 기록 · 전월 포함일 일평균 대비 · 목적지 확인 기록 기준',today:'선택일',note:'예정 출발시각 기준 수집 기록이며 운항 확정 실적이 아닙니다.',unknown:'미분류 제외 (오늘 / 전월)'},en:{collected:'Collected',unavailable:'The current-day comparison basis is unverified.',growth:'Largest current-day destination increase',up:'Today’s increases · Top 5',down:'Today’s decreases · Top 5',basis:'Provisional current-day departures vs prior-month included-day means · classified destinations',today:'Selected day',note:'Collected records by scheduled departure time; not certified actual operations.',unknown:'Unclassified excluded (today / prior month)'},zh:{collected:'收集',unavailable:'今日出发比较依据尚未确认。',growth:'今日增幅最大的目的地',up:'今日出发增加 · 前5',down:'今日出发减少 · 前5',basis:'今日暂定出发记录与上月纳入日期日均比较 · 已确认目的地记录',today:'所选日',note:'按计划出发时间收集的记录，不代表已确认实际运营。',unknown:'排除未分类（今日 / 上月）'},ja:{collected:'収集',unavailable:'今日の出発便の比較根拠を確認できません。',growth:'今日最も増えた目的地',up:'今日の出発便増加 · 上位5',down:'今日の出発便減少 · 上位5',basis:'今日の暫定出発記録と前月収集日の日平均を比較 · 目的地確認済み記録',today:'選択日',note:'出発予定時刻に基づく収集記録であり、確定した運航実績ではありません。',unknown:'未分類を除外（今日 / 前月）'}}[lang];
 const dailyComparison=glanceDayComparison(day,data?.total??null,previous,scope==='all'?'ALL':scope);
 const overviewMonth=previous?.includedDays.length?previous:current;
 const overviewDays=overviewMonth?.includedDays??[];
 const overviewMean=overviewDays.length&&overviewDays.every(value=>value<day)?overviewMonth!.scopes[scope==='all'?'ALL':scope].total/overviewDays.length:null;
 const flightBaseline=!referenceOnly&&cardTotal!==null&&overviewMean!==null?{mean:overviewMean,delta:cardTotal-overviewMean,percent:overviewMean>0?(cardTotal/overviewMean-1)*100:null,days:overviewDays.length,start:[...overviewDays].sort()[0],end:[...overviewDays].sort().at(-1)!,previous:overviewMonth===previous,evidence:{month:overviewMonth!.month,includedDays:overviewDays,through:overviewMonth!.through,excludedDays:overviewMonth!.excludedDays.map(row=>row.day),expectedDays:overviewMonth!.eligibleDays,provenance:'collected' as const},basis:airportMonthPeriodLabel(overviewMonth,overviewMonth!.month,lang)}:null;
 const dailyCopy={ko:{today:'오늘 출발편',selected:'선택일 출발편',versus:'전월 일평균 대비',missing:'비교 불가',basis:'하루 전체 출발 예정편 · 전월 포함일 기준',mean:'전월 일평균'},en:{today:'Today’s departures',selected:'Selected-day departures',versus:'vs previous-month daily mean',missing:'Comparison unavailable',basis:'Whole-day scheduled departures · included dates of previous month',mean:'Previous-month daily mean'},zh:{today:'今日出发航班',selected:'所选日出发航班',versus:'较上月日均',missing:'无法比较',basis:'全天计划出发航班 · 按上月计入日期',mean:'上月日均'},ja:{today:'今日の出発便',selected:'選択日の出発便',versus:'前月の日平均比',missing:'比較不可',basis:'終日の出発予定便 · 前月の集計対象日基準',mean:'前月の日平均'}}[lang];
 const names=new Intl.DisplayNames([lang],{type:'region'}),fmt=new Intl.NumberFormat(lang,{maximumFractionDigits:1}),integer=new Intl.NumberFormat(lang,{maximumFractionDigits:0});
 // The summary already validates whole-day coverage and aggregate intervals. Never sum hourly/remaining snapshots here.
 const pc=passengerCopy[lang],forecastAirport=summary?.serviceDateKst===day&&summary.airport.serviceDateKst===day?summary.airport:null;
 const forecastTerminal=scope==='T2'?'T2':'T1',forecastScope=scope==='all'?'T1 + T2':scope==='T2'?'T2':pc.shared;
 const forecastCoverage=scope==='all'?forecastAirport?.forecastCoverage?.all:forecastAirport?.forecastCoverage?.byTerminal?.[forecastTerminal];
 const forecastTotal=scope==='all'?forecastAirport?.todayExpectedPassengersTotal:forecastAirport?.todayExpectedPassengersByTerminal?.[forecastTerminal];
 const forecastPassengers=forecastCoverage==='COMPLETE'&&typeof forecastTotal==='number'&&Number.isFinite(forecastTotal)&&forecastTotal>=0?forecastTotal:null;
 const forecastAt=scope==='all'?forecastAirport?.passengerForecastRetrievedAt:forecastAirport?.passengerForecastRetrievedAtByTerminal?.[forecastTerminal];
 const transferPassengers=forecastAirport?transferForecastTotal(day,scope==='all'?'all':forecastTerminal,forecastAirport.transferForecast):null;
 const referenceSum=forecastAirport?passengerReferenceSum(forecastPassengers,forecastCoverage,day,scope==='all'?'all':forecastTerminal,forecastAirport.transferForecast):null;
 const sumLabel=({ko:'단순 합계',en:'Arithmetic sum',zh:'简单合计',ja:'単純合計'})[lang];
 const queues=isToday?summary?.airport.congestion??[]:[],wait=glanceLongestWait(queues.filter(row=>scope==='all'||row.terminal===(scope==='CONCOURSE'?'T1':scope)),clock);
 const useOfficialWait=Boolean(overviewHeading&&isToday&&!settling&&!wait);
 const officialWaitUrl=lang==='ko'
  ?scope==='T2'?'https://www.airport.kr/ap_ko/6652/subview.do':'https://www.airport.kr/ap_ko/6650/subview.do'
  :scope==='T2'?'https://www.airport.kr/ap_en/6655/subview.do':'https://www.airport.kr/ap_en/6654/subview.do';
 const futureReady=Boolean(data&&summary&&Number.isFinite(clock)&&Number.isFinite(Date.parse(summary.generatedAt)));
 const upcoming=futureReady&&data?glanceUpcoming(day,data.departures,clock):null;
 const future=isToday&&futureReady&&data?glanceFutureWindow(day,data.departures,clock,futureHours):null;
 const fc={ko:{title:'향후 시간대 항공편 분포',hours:'시간',ahead:'향후',zones:'앞으로 출발편이 가장 많은 구역',countries:'곧 몰리는 목적지',basis:'선택 구간 출발 예정편 · 하루 전체와 별도 · 고객 수·매장 혼잡 아님',zoneBasis:'아래 비중은 각 건물 전체 기준 · 미정 포함',countryBasis:'선택 구간 전체 편수 기준 · 승객 국적 아님',closed:'오늘과 확인된 기준시각에서만 제공',midnight:'자정까지 표시 · 다음 날 자료 미포함',none:'선택 구간에 확인된 예정편 없음',more:'목적지 전체',unplaced:'건물 미정'},en:{title:'Upcoming flight distribution',hours:'h',ahead:'Next',zones:'Area with the most upcoming departures',countries:'Destinations in the same window',basis:'Scheduled flights in selected window · separate from whole-day totals · not customers or shop crowding',zoneBasis:'Shares below use each building’s total, including unknown',countryBasis:'Share of all flights in this window · not passenger nationality',closed:'Available only for today with a verified clock',midnight:'Capped at midnight · next-day data not included',none:'No verified scheduled departures in this window',more:'All destinations',unplaced:'Unknown building'},zh:{title:'未来时段航班分布',hours:'小时',ahead:'未来',zones:'未来出发航班最多的区域',countries:'同时段主要目的地',basis:'所选时段计划出发航班 · 与全天分开 · 非顾客人数或店铺拥挤度',zoneBasis:'下列比例以各建筑全部航班为基数，含未定',countryBasis:'以所选时段全部航班为基数 · 非旅客国籍',closed:'仅限今日且基准时间已确认',midnight:'截至午夜 · 不含次日资料',none:'所选时段无已确认计划出发航班',more:'全部目的地',unplaced:'建筑未定'},ja:{title:'今後の時間帯の便分布',hours:'時間',ahead:'今後',zones:'今後の出発便が最も多いエリア',countries:'同じ時間帯の主な目的地',basis:'選択時間帯の出発予定便 · 終日の値とは別 · 顧客数や店舗混雑ではありません',zoneBasis:'下記比率は各建物の全便が分母・未定を含む',countryBasis:'選択時間帯の全便が分母 · 旅客の国籍ではありません',closed:'今日かつ基準時刻を確認できる場合のみ',midnight:'午前0時まで · 翌日の資料は含みません',none:'選択時間帯に確認済みの出発予定便なし',more:'目的地をすべて表示',unplaced:'建物未定'}}[lang];
 const increaseReady=Boolean(isToday&&futureReady&&payload?.truncated===false&&payload.serviceDateKst===day&&payload.retrievedAt&&Number.isFinite(Date.parse(payload.retrievedAt)));
 const increase=glanceDestinationIncrease(day,data?.departures??null,clock,futureHours,increaseReady);
 const gc={ko:{title:'다음 시간대에 늘어나는 목적지',before:'비교',after:'다음',basis:'같은 길이 · 출발편 비교',hold:'비교 보류',midnight:'자정 이후 비교 자료 없음',none:'늘어난 목적지 없음',unknown:'미분류',excluded:'비교 제외',uncertain:'미분류가 있어 증가 여부를 확정할 수 없습니다.',more:'목적지별 증감',known:'확인된 목적지 기준',records:'보유 예정편 기준 · 실제 고객 수 아님'},en:{title:'Destinations increasing in the next window',before:'Compare',after:'Next',basis:'Equal duration · scheduled departures',hold:'Comparison on hold',midnight:'Next-day comparison unavailable',none:'No destination increased',unknown:'Unclassified',excluded:'Excluded from ranking',uncertain:'Unclassified flights prevent a definite no-increase conclusion.',more:'Changes by destination',known:'Known destinations only',records:'Available scheduled records · not customer counts'},zh:{title:'下一时段增加的目的地',before:'比较',after:'下一时段',basis:'等长时段 · 计划出发班次',hold:'暂缓比较',midnight:'缺少次日比较资料',none:'没有增加的目的地',unknown:'未分类',excluded:'不参与排名',uncertain:'存在未分类航班，无法确定是否有增长。',more:'各目的地增减',known:'仅已确认目的地',records:'现有计划航班 · 非顾客人数'},ja:{title:'次の時間帯に増える目的地',before:'比較',after:'次',basis:'同じ長さ · 出発予定便の比較',hold:'比較保留',midnight:'翌日の比較資料なし',none:'増えた目的地なし',unknown:'未分類',excluded:'順位から除外',uncertain:'未分類便があるため増加の有無は断定できません。',more:'目的地別の増減',known:'確認済み目的地のみ',records:'保有する予定便 · 顧客数ではありません'}}[lang];
 const availabilityCopy={ko:{failed:'항공편 조회 실패',missing:'해당 시간대 정보 없음',partial:'일부 자료만 확인 · 비교 불가',comparison:'비교 자료 없음',zero:'비교 구간 출발편 0편'},en:{failed:'Flight lookup failed',missing:'No information for this window',partial:'Partial records · comparison unavailable',comparison:'Comparison unavailable',zero:'0 departures in both windows'},zh:{failed:'航班查询失败',missing:'该时段暂无资料',partial:'仅部分资料 · 无法比较',comparison:'暂无比较资料',zero:'两个时段出发航班均为0'},ja:{failed:'便情報の取得に失敗',missing:'この時間帯の情報なし',partial:'一部の資料のみ・比較不可',comparison:'比較資料なし',zero:'比較する両時間帯の出発便0便'}}[lang];
 const unavailableIncrease=pendingText??(loaded?.status==='FAILED'?availabilityCopy.failed:payload?.truncated?availabilityCopy.partial:!ready?availabilityCopy.missing:availabilityCopy.comparison);
 const increaseRest=increase.status==='READY'?increase.rows.filter(row=>!increase.leaders.includes(row)):[];
 const zoneCopy={ko:{destinations:'이 구역 주요 목적지',same:'같은',denominator:'선택 범위'},en:{destinations:'Destinations from this area',same:'Same',denominator:'Selected scope'},zh:{destinations:'本区域目的地',same:'同一',denominator:'所选范围'},ja:{destinations:'このエリアの目的地',same:'同じ',denominator:'選択範囲'}}[lang];
 const mainLabel=({ko:'T1 본관',en:'T1 main',zh:'T1 主楼',ja:'T1 本館'})[lang],sharedNote=({ko:'탑승동도 T1에서 출국수속 · 대기는 T1 공통 관측',en:'Concourse flights also use T1 departure processing · queues are shared T1 observations',zh:'卫星厅航班也在T1办理出境 · 排队为T1共同观测',ja:'搭乗棟もT1で出国手続き · 待ち時間はT1共通の観測'})[lang];
 const scopeName=scope==='all'?c.all:scope==='T1'?mainLabel:scope==='CONCOURSE'?c.concourse:scope,zoneLeader=future?.leaders[0]?.flights;
 const zoneDenominator=future?({ko:`${scopeName} · 선택 시간대 총 ${future.total}편${zoneLeader!==undefined?` 중 ${zoneLeader}편`:''}`,en:`${scopeName} · ${zoneLeader!==undefined?`${zoneLeader} of `:''}${future.total} flights in selected window`,zh:`${scopeName} · 所选时段共${future.total}班${zoneLeader!==undefined?`，其中${zoneLeader}班`:''}`,ja:`${scopeName} · 選択時間帯の全${future.total}便${zoneLeader!==undefined?`のうち${zoneLeader}便`:''}`})[lang]:'';
 const compactCopy={ko:{zones:'구역별 보기',basis:'출발편 기준',building:'해당 건물 기준',rules:'집계 기준'},en:{zones:'All zones',basis:'Scheduled departures',building:'Share of this building',rules:'Counting basis'},zh:{zones:'各区域',basis:'计划出发航班',building:'以该建筑为基数',rules:'统计依据'},ja:{zones:'エリア別',basis:'出発便基準',building:'当該建物の比率',rules:'集計基準'}}[lang];
 const windowLabel=({ko:'집계 시간',en:'Counting window',zh:'统计时段',ja:'集計時間'})[lang];
 // Format the existing aggregation boundaries only; do not extend the available day or change counts.
 function windowTime(start:number,end:number){
  const startDay=kstDayOf(new Date(start).toISOString()),endDay=kstDayOf(new Date(end).toISOString());
  if(compactHome&&startDay!==endDay){
   const from=startDay.slice(5).replace('-','/');
   const to=(end+9*3600000)%86400000===0?'24:00':endDay.slice(5).replace('-','/')+' '+shortFutureTime(end);
   return from+' '+shortFutureTime(start)+'~'+to;
  }
  return startDay===endDay?`${shortFutureTime(start)} ~ ${shortFutureTime(end)}`:`${startDay} ${shortFutureTime(start)} ~ ${endDay} ${shortFutureTime(end)}`;
 }
 function shortFutureTime(value:number){return new Intl.DateTimeFormat(lang,{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));}
 const stamp=(value:string|null|undefined)=>value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(lang,{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value))+' KST':'—';
 const shortTime=(value:string)=>new Intl.DateTimeFormat(lang,{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value));
 const minuteText=(minute:number)=>`${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}`;
 const details=`/${lang}/airport?${scope==='CONCOURSE'?'building=CONCOURSE':`terminal=${scope}`}${day?`&date=${day}`:''}`;
 // Where each glance link lands (the airport page reveals these ids once its client data has mounted:
 // app/use-airport-hash-reveal.ts). The concourse page has no checkpoint or departure-map section:
 // its waits are T1's (the tile already shows T1 queues) and its map is the concourse view itself.
 const dateQuery=day?`&date=${day}`:'';
 const targets={
  forecast:`/${lang}/airport?terminal=${scope==='all'?'all':forecastTerminal}${dateQuery}#airport-forecast-title`,
  wait:scope==='CONCOURSE'?`/${lang}/airport?terminal=T1${dateQuery}#airport-checkpoints-title`:`${details}#airport-checkpoints-title`,
  map:scope==='CONCOURSE'?`${details}#airport-concourse`:`${details}#airport-departure-model-slot`,
  countries:lang==='ko'||lang==='zh'||lang==='en'?`/${lang}/airport-countries?mode=zones&building=${scope}${dateQuery}#airport-zone-countries`:`${details}#airport-zone-countries`,
  monthCountries:lang==='ko'?`/ko/airport-countries?mode=zones&building=${scope}${dateQuery}#airport-month-destinations`:`${details}#airport-month-destinations`,
 };
 // While a value is unknown its placeholder keeps the loaded shape: an invisible pseudo-element of that shape (.glance-hold, outside the DOM
 // text) with the dash laid over its start, so the tiles, the day comparison and the picture labels already occupy the box the data will fill.
 // The shell font's figures are proportional ("1" is narrow), so date shapes carry the digits a KST date usually has rather than all zeros.
 // One table shape for both lists. Until the month request settles it says "checking"; once
 // comparisons exist but none goes this way it says so, never "no data".
 const rankingTable=(rows:CountryDayChange[],none:string)=><>{rows.length>0&&<table><thead><tr><th>{ui.country}</th><th>{previous?.month??previousMonthText}</th><th>{todayRanking?day:monthText}</th><th>{c.change}</th></tr></thead><tbody>{rows.map(row=><tr key={row.country} data-country={row.country}><th scope="row">{compactHome?<span className="kt-rank-name"><CountryFlag code={row.country} size={21}/>{names.of(row.country)??row.country}</span>:countryLabel(row.country)}</th><td>{fmt.format(row.previous)}</td><td>{fmt.format(row.current)}</td><td><CountChange delta={row.delta} format={fmt.format} lang={lang}/></td></tr>)}</tbody></table>}{!rows.length&&<p role="status">{comparable?none:settling||(month&&monthRequest.pending)||(todayRanking&&weekReference.pending)?c.loading:todayRanking?rankCopy.unavailable:c.missing}</p>}</>;
 const hold=(shape:string,mark='—')=><i className="glance-hold" data-shape={shape}>{mark&&<b>{mark}</b>}</i>;
 const dayText=day||(summary===undefined?hold('2000-01-01'):'—'),monthText=month||(summary===undefined?hold('2000-01'):'—'),previousMonthText=previousMonth||(summary===undefined?hold('2000-01'):'—');
 const monthPending=monthRequest.reply===undefined,daysText=(row:typeof current)=>row?.includedDays.length??(monthPending?hold('00'):'—'),daysUnit=(row:typeof current)=>row?`${row.includedDays.length} ${ui.dayUnit}`:monthPending?hold(`00 ${ui.dayUnit}`):'—';
 const stampHold=hold(stamp('2000-01-01T00:00:00+09:00')),totalText=data?fmt.format(data.total):pendingText?hold('000'):'—';
 // With no date chosen the home shows today: its label does not wait for the summary to say so (one line in every language, unlike the
 // selected-day label), and the live-only lines (observation time, queue labels) keep their box while that summary is still on its way.
 const todayView=date===null,todayLabel=isToday||(todayView&&summary===undefined),liveHold=todayView?pendingText:null;
 const buildingNames={T1:mainLabel,CONCOURSE:c.concourse,T2:'T2'},countryName=(country:string)=>country==='KR'?dc.domestic:names.of(country)??country;
  const countryLabel=(country:string)=>{const src=countryFlag(country);return <span className="glance-country-name">{src&&<img src={src} width="18" height="18" alt="" loading="lazy" decoding="async"/>}<span>{countryName(country)}</span></span>;};
 const knownCountries=data?.countries.filter(row=>row.country!==null)??[],unknownCountry=data?.countries.find(row=>row.country===null);
 const countryLimit=knownCountries[5]?.flights??0,leadingCountries=knownCountries.filter((row,index)=>index<6||row.flights===countryLimit);
 const eventFlights:EventFlightContext={day,scope,status:data?'READY':payload?.truncated?'PARTIAL':settling?'LOADING':'MISSING',countries:data?.countries??[],baseline:previous,baselinePending:monthRequest.pending};
 const countryDays=previous?.includedDays??[];
 const staffCountryChanges=!interruptedFlights&&data&&previous&&countryDays.length&&countryDays.every(value=>value<day)?data.countries.flatMap(row=>{
  if(!row.country||row.country==='KR')return [];
  const total=previous.scopes[monthScope].destinationCountries[row.country];
  if(total===undefined)return [];
  const mean=total/countryDays.length,delta=row.flights-mean;
  return mean>=10&&Math.abs(delta)>=2?[{country:row.country,label:names.of(row.country)??row.country,count:row.flights,mean,delta,percent:mean>0?delta/mean*100:null,month:previous.month,days:countryDays.length,basis:airportMonthPeriodLabel(previous,previous.month,lang)}]:[];
 }).sort((a,b)=>Math.abs(b.delta)-Math.abs(a.delta)):[];
 const selectedCountryChanges=staffCountryChanges.slice(0,2).map(row=>({...row,basis:airportMonthPeriodLabel(previous,row.month,lang)}));
 const countryRow=(row:{country:string|null;flights:number},desktopExtra=false)=><li key={row.country??'UNKNOWN'} data-country={row.country??'UNKNOWN'} data-desktop-extra={desktopExtra||undefined}><span>{row.country===null?dc.unknown:countryLabel(row.country)}</span><span>{fmt.format(row.flights)} {c.unit}</span><strong>{data&&data.total>0?`${integer.format(row.flights/data.total*100)}%`:'—'}</strong></li>;
 const waitValue=(value:NonNullable<typeof wait>)=>`${value.minutes}${value.row.waitTimeRaw==='60+'?'+':''} ${ic.minute}`;
 // Keep the platform date picker and keyboard editing. In the Korean view
 // the resting caption follows KST even when the browser uses US date order.
 const dateCaption=published&&lang==='ko'&&day&&Number.isFinite(Date.parse(day))
  ?new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',weekday:'short'}).format(new Date(day)):null;
 const overviewContext:GlanceOverviewContext={exactFlightScan:!!cardScan||!!retainedScan,retainedFlightAt:retainedScan&&saved?new Date(saved.retrievedAt).toLocaleTimeString('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit'}):undefined,interruptedFlights:referenceOnly?{retrievedAt:validHeldSchedule?.retrievedAt??null,referenceMean:overviewMonth===previous?overviewMean:null,referenceBasis:overviewMonth?airportMonthPeriodLabel(overviewMonth,overviewMonth.month,lang):undefined}:undefined,comparisonPending:settling||referenceMonth.pending||monthRequest.pending,weekPending:weekReference.pending||settling,weekReference:cardReference?.day===day?cardReference:null,eventFlights,passengerBaseline:referenceMonth.reply?.data?.[scope==='all'?'all':forecastTerminal]??null,selectedCountryChanges,day,scope,flights:cardTotal,passengers:forecastPassengers,transferPassengers,tomorrowTransferStatus:lang==='ko'?tomorrowTransferStatus(day,clock,transferPassengers,summary!==undefined):null,referenceSum:referenceSum?.total??null,flightComparison:dailyComparison,flightBaseline};
 const visibleGrowth=increase.status!=='READY'?[]:compactHome?
   increase.rows.filter(row=>row.country!=='KR'&&row.delta>0).slice(0,3):increase.leaders;
 const destinationsPanel=<section className="glance-destinations" aria-label={dc.title}>{!hideRepeatedFlightSummary&&<div className="glance-day-comparison" data-testid="glance-day-comparison"><strong>{todayLabel?dailyCopy.today:dailyCopy.selected} {totalText} {c.unit}</strong><p>{airportMonthPeriodLabel(previous,previousMonth,lang)} {lang==='ko'?'대비':lang==='en'?'comparison':lang==='zh'?'相比':'比'} {dailyComparison?<><b><CountChange delta={dailyComparison.delta} format={fmt.format} lang={lang} unit={` ${c.unit}`}/></b> (<ChangeRate value={dailyComparison.percent} lang={lang}/>)</>:pendingText??dailyCopy.missing}</p><small>{dayText} KST · {scopeName} · {dailyCopy.basis}<br/>{previousMonthText} · {ui.days} {daysText(previous)} {ui.dayUnit}{dailyComparison?` · ${dailyCopy.mean} ${fmt.format(dailyComparison.mean)} ${c.unit}`:pendingText?hold(` · ${dailyCopy.mean} 000.0 ${c.unit}`,''):''}</small></div>}<div className="glance-section-head"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{dc.title}</h2><span>{dayText}</span></div><p>{dc.basis}</p>{data?<><ul>{knownCountries.map(row=>countryRow(row,!leadingCountries.includes(row)))}{unknownCountry&&countryRow(unknownCountry)}</ul>{data.total===0&&<p>0 {c.unit}</p>}</>:<p role="status">{pendingText??c.missing}</p>}<a className="glance-detail-link" href={targets.countries}>{dc.more}{data?` (${knownCountries.length})`:''} ↗</a></section>;
 const briefData=<div className="glance-brief-data">{!hasOverview&&destinationsPanel}
   {(!interruptedFlights||comparable)&&<section className="glance-ranking"><div className="glance-section-head"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{todayRanking?rankCopy.up:ic.growthTitle}</h2></div>{!compactHome&&<><p>{todayRanking?rankCopy.basis:c.basis}</p><p className="glance-included-days">{ui.days} · {c.previous} {daysUnit(previous)} / {todayRanking?rankCopy.today:c.current} {todayRanking?(todayRanking.days===1?(lang==='en'?'1 day':`1 ${ui.dayUnit}`):'—'):daysUnit(current)}</p></>}<div className="glance-ranking-list" data-testid="glance-ranking-increase">{rankingTable(ranking,ic.noGrowth)}</div>{/* Owner: the decrease list sits right under the increase list, one note and one link below both. */}<div className="glance-ranking-list glance-ranking-decline" data-testid="glance-ranking-decrease"><div className="glance-section-head"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{todayRanking?rankCopy.down:ic.declineTitle}</h2></div>{rankingTable(declines,ic.noDecline)}</div>{compactHome?<small>전월 하루 평균 대비 · 출발 예정편</small>:<small>{todayRanking?<>{rankCopy.note} {rankCopy.unknown} {todayRanking.status==='READY'?todayRanking.unknownCurrent:'—'} / {todayRanking.status==='READY'?todayRanking.unknownPrevious:'—'} · {rankCopy.collected} {stamp(todayRanking.retrievedAt)}</>:ui.mean}</small>}<a className="glance-detail-link" href={todayRanking?targets.countries:targets.monthCountries}>{c.detail} ↗</a></section>}</div>;
 const terminalFigure=!compactHome&&<section className="glance-airport" aria-label={ui.layout}><div className="glance-map-heading"><span>{interruptedFlights?flightFallbackCopy[lang].partial:c.total} · {scopeName} <strong>{totalText} {c.unit}</strong></span><a href={targets.map}>{c.detail} ↗</a></div><div className="glance-art-frame" data-artwork={artworkSrc?'ready':'pending'}>
   {artworkSrc?<img src={artworkSrc} srcSet={artworkSrcSet??"/images/airport-glance/approved-v1-480.webp 480w, /images/airport-glance/approved-v1-960.webp 960w, /images/airport-glance/approved-v1-1100.webp 1100w, /images/airport-glance/approved-v1-1200.webp 1200w, /images/airport-glance/approved-v1-1448.webp 1448w"} sizes={artworkSizes??(published?'(max-width:365px) calc(100vw - 52px), (max-width:700px) calc(100vw - 60px), (max-width:820px) calc(100vw - 84px), (max-width:895px) calc(100vw - 96px), 800px':'(max-width:700px) calc(100vw - 24px), (max-width:848px) calc(100vw - 48px), 800px')} width="1448" height="1086" alt="" decoding="async" fetchPriority="high"/>:<div className="glance-art-pending">{c.art}</div>}
   {(['T1','CONCOURSE','T2'] as const).map(building=>{const counts=data?.buildings[building],shares=counts?selectedZoneShares(counts):null,queue=building==='CONCOURSE'?null:glanceLongestWait(queues.filter(row=>row.terminal===building),clock);return <section key={building} className={`glance-building glance-building-${building}`} aria-label={buildingNames[building]} data-selected={scope==='all'||scope===building}><h2><span className="glance-building-label">{buildingNames[building]}</span> <span>{counts?`${counts.total} ${c.unit}`:pendingText?hold(`000 ${c.unit}`):'—'}</span></h2><dl>{(['WEST','CENTER','EAST'] as const).map(side=><div key={side}><dt>{({WEST:c.west,CENTER:c.center,EAST:c.east})[side]}</dt><dd>{shares?.[side]!==null&&shares?.[side]!==undefined?`${integer.format(shares[side]!)}%`:pendingText?hold('00%'):'—'}</dd></div>)}</dl>{queue?<small className="glance-map-queue" data-wait-alert={isLongWait(queue.minutes)||undefined} data-queue-terminal={building}>{ic.waitShort} {waitValue(queue)} · {queue.row.zone.replace(/^DG(\d+)_/,'$1')} · {shortTime(queue.row.observedAt)}</small>:building!=='CONCOURSE'&&liveHold&&<small className="glance-map-queue glance-hold" data-shape={`${ic.waitShort} 00 ${ic.minute} · 0A · 00:00`}/>}{counts&&counts.UNVERIFIED>0&&<small className="glance-location-note">{c.unknown} {counts.UNVERIFIED} {c.unit}</small>}</section>;})}
  </div><details className="glance-context"><summary>{artworkNote??c.concept}</summary><p>{c.scope}</p><p>{c.scheduled}</p></details>{data&&data.unverifiedBuilding>0&&<p>{ui.building} {data.unverifiedBuilding} {c.unit}</p>}</section>;
 const checkpointDetails=published&&overviewHeading?<HomeCheckpointDetails summary={summary} now={clock} lang={lang} scope={scope}/>:null;
 const flowBelowForecast=compactHome&&phone;
 const showZoneDetails=!compactHome||!phone;
 const extras=overviewExtras&&<div className="glance-overview-extras"><HolidayFlights.Provider value={compactHome?{flights:eventFlights,changes:selectedCountryChanges}:undefined}>{overviewExtras}</HolidayFlights.Provider></div>;
 const flow=(
  <section className="glance-insights" aria-label={overviewHeading?undefined:ui.summary} aria-labelledby={overviewHeading?'airport-staff-briefing-title':undefined}>
   {!hideRepeatedPassengerSummary&&<div className="glance-passenger-pair">
   <a className="glance-passengers" href={targets.forecast} data-testid="glance-key-passengers"><span>{todayLabel?pc.today:pc.selected}</span><strong>{forecastPassengers!==null?`${integer.format(forecastPassengers)}${pc.people}`:forecastCoverage==='PARTIAL'?pc.partial:summary===undefined?c.loading:ic.unavailable}</strong><small>{dayText} · {forecastScope} · {pc.basis} · {pc.collected} {summary===undefined?stampHold:stamp(forecastAt)}</small></a>
   <a className="glance-transfers" href={targets.forecast} data-testid="glance-key-transfers"><span>{pc.transfer}</span><strong>{referenceSum&&<span className="glance-sum-operator">+ </span>}{transferPassengers!==null?`${integer.format(transferPassengers)}${pc.people}`:summary===undefined?c.loading:ic.unavailable}</strong><small>{dayText} · {forecastScope} · {pc.transferBasis}</small></a>
   <div className="glance-passenger-sum" data-testid="glance-key-sum"><span>{sumLabel}</span><strong>{referenceSum&&<span className="glance-sum-operator">= </span>}{referenceSum?`${integer.format(referenceSum.total)}${pc.people}`:'—'}</strong><small>{passengerReferenceCopy.arithmeticNote[lang]}</small></div>
   </div>}
   {overviewHeading&&<h2 data-heading="section" id="airport-staff-briefing-title" className="glance-workday-heading"><span className="heading-marker" aria-hidden="true"/>{chineseText(lang,"주목할 공항 흐름")}</h2>}
   {(!compactHome||!wait)&&<a href={useOfficialWait?officialWaitUrl:targets.wait} data-testid="glance-key-wait" data-wait-alert={!useOfficialWait&&isLongWait(wait?.minutes)||undefined}>{compactHome&&<span className="kt-flow-icon" aria-hidden="true"><GlanceIcon name="clock" size={19}/></span>}<h3 className="airport-flow-item-title"><span className="heading-marker" aria-hidden="true"/><span className="airport-flow-check" aria-hidden="true">✓</span>{useOfficialWait?flightFallbackCopy[lang].title:overviewHeading&&!isToday?chineseText(lang,'출국장 대기'):ic.wait}</h3><strong>{useOfficialWait?flightFallbackCopy[lang].action:wait?<><span className="flow-wait-location">{wait.row.terminal} {friendlyCheckpointName(wait.row.zone,lang)}</span><span className="flow-inline-separator"> · </span><span className="flow-wait-reading"><span className="flow-wait-number">{wait.minutes}{wait.row.waitTimeRaw==='60+'?'+':''}</span> <span className="flow-wait-unit">{ic.minute}</span></span></>:overviewHeading&&!isToday?chineseText(lang,'오늘 자료에서 확인'):pendingText??ic.unavailable}</strong><small>{useOfficialWait?flightFallbackCopy[lang].source:wait?`${shortTime(wait.row.observedAt)} KST · ${ic.waitBasis}${wait.tied?` · ${ic.tie}`:''}`:<>{ic.waitBasis}{liveHold&&hold(` · 00:00 KST · ${ic.tie}`,'')}</>}</small></a>}
   <a href={targets.map} data-testid="glance-key-upcoming">{compactHome&&<span className="kt-flow-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><path d="m2 12.5 1-1.6 4.4 1.3 3.3-2-5.8-6 2.2-1.1 8.2 4.5 4.4-2.4c2.3-1.2 3.7 1.5 1.5 2.9L8 15.6 2 12.5Z"/><path d="M2 19h20v2H2z"/></svg></span>}<h3 className="airport-flow-item-title"><span className="heading-marker" aria-hidden="true"/><span className="airport-flow-check" aria-hidden="true">✓</span>{overviewHeading&&!isToday?chineseText(lang,'출발편 집중 시간'):ic.upcoming}</h3><strong>{overviewHeading&&!isToday?chineseText(lang,'오늘 자료에서 확인'):upcoming?<><span className="flow-upcoming-time">{minuteText(upcoming.startMin)} ~ {minuteText(upcoming.endMin)}</span><span className="flow-inline-separator"> · </span><span className="flow-upcoming-count">{upcoming.flights} {c.unit}</span></>:futureReady?ic.noUpcoming:pendingText??ic.unavailable}</strong><small>{dayText} KST · {interruptedFlights?flightFallbackCopy[lang].partial:ic.upcomingBasis}{upcoming?.tied?` · ${ic.tie}`:''}</small></a>
   {(!compactHome||!todayRanking||!selectedCountryChanges.length)&&<a href={todayRanking||useDestinationDetail?targets.countries:targets.monthCountries} data-testid="glance-key-growth">{compactHome&&<span className="kt-flow-icon" aria-hidden="true"><GlanceIcon name="board" size={19}/></span>}<h3 className="airport-flow-item-title"><span className="heading-marker" aria-hidden="true"/><span className="airport-flow-check" aria-hidden="true">✓</span>{useDestinationDetail?flightFallbackCopy[lang].destinations:todayRanking?rankCopy.growth:ic.growth}</h3><strong>{useDestinationDetail?flightFallbackCopy[lang].seeDestinations:growth?<>{countryLabel(growth.country)} <CountChange delta={growth.delta} format={fmt.format} lang={lang} unit={ui.perDay}/>{ranking[1]&&sameDailyChange(ranking[1].delta,growth.delta)?` · ${ic.tie}`:''}</>:comparable?ic.noGrowth:pendingText??(todayRanking?rankCopy.unavailable:ic.unavailable)}</strong><small>{useDestinationDetail?flightFallbackCopy[lang].partial:<>{previousMonthText} → {todayRanking?dayText:monthText} · {ui.days} {daysText(previous)} / {todayRanking?(todayRanking.days??'—'):daysText(current)} {ui.dayUnit}</>}</small></a>}
   {overviewHeading&&!compactHome&&<AirportStaffBriefing lang={lang} day={day} changes={staffCountryChanges} flights={eventFlights} retrievedAt={payload?.retrievedAt??null}/>}
   {!flowBelowForecast&&extras}
  </section>
 );
 // Render the same dashboard before the stage ref attaches, including server HTML.
 const overview=published&&overviewHeading?<DepartureOverview
   closeMonth={monthRequest.retained?undefined:monthRequest.reply??undefined}
   verifiedFlightDay={payload?.truncated===false && (payload.basis==='COLLECTED_FLIGHT_RECORDS'||payload.basis==='OFFICIAL_DEPARTURE_SCHEDULE') ? payload.serviceDateKst : undefined}
   afterForecast={flowBelowForecast?flow:null}
   checkpointDetails={checkpointDetails}
   comparisonContext={compactHome?overviewContext:undefined}
   evidence={compactHome?overviewHeading?.({...overviewContext,placement:'hero'}):undefined}
   comparisons={compactHome?briefData:null} scopeNote={compactHome?sharedNote:undefined}
   lang={lang} day={day} scope={scope} now={clock} pending={summary===undefined} queues={forecastAirport?queues:[]}
   onScope={chooseScope} onDate={setDate} generatedAt={summary?.generatedAt} isToday={isToday} flightDate={payload?.retrievedAt}
   comparisonFlights={isToday&&payload?.serviceDateKst===day&&payload.truncated===false&&!interruptedFlights?data?.allDepartures:undefined}
   departures={data?.departures} destinations={data?.countries} countryHref={targets.countries} scheduled={cardTotal} transfers={transferPassengers} interrupted={interruptedFlights}
   passengers={forecastPassengers} forecastHref={targets.forecast} forecastAt={forecastAt}
   timeline={scope==='all'?forecastAirport?.passengerForecastTimeline:forecastAirport?.passengerForecastTimelineByTerminal?.[forecastTerminal]}
  />:null;
 const Container=published?'section':'main';
 return <Container ref={motionRoot} className="glance-preview" data-testid="airport-glance-preview">
  {!published&&<header className="glance-header"><a href={`/${lang}/airport`} className="glance-brand">KORETAIL<span>Retail Demand Signals for Korea</span></a><nav aria-label={ui.main}><a href={details}>{c.detail}</a></nav></header>}
  {!hideTitle&&<div className="glance-heading"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{c.title}</h1>{!published&&<small>{c.preview}</small>}</div>}
  {!compactHome&&<>
  <div className="glance-controls"><div role="group" aria-label={ui.terminal}>{(['all','T1','CONCOURSE','T2'] as const).map(value=><button key={value} aria-label={value==='all'?c.all:value==='CONCOURSE'?c.concourse:value} aria-pressed={scope===value} onClick={()=>chooseScope(value)}>{value==='all'?c.all:value==='T1'?mainLabel:value==='CONCOURSE'?c.concourse:value}{scope===value&&<i className="glance-selection-rule" aria-hidden="true"/>}</button>)}</div><label className="glance-date-control">{c.date}<input name="airport-date" autoComplete="off" type="date" value={day} onChange={event=>{if(event.target.value)setDate(event.target.value);}}/>{dateCaption&&<span className="glance-date-caption" aria-hidden="true">{dateCaption}</span>}</label><button className="glance-today" data-current={date===null} onClick={()=>setDate(null)}>{c.today}</button><span>KST</span></div>
  <p className="glance-shared-note" data-testid="glance-shared-processing">{sharedNote}</p>
  </>}
  {overview&&(stage?createPortal(overview,stage):compactHome&&overview)}
  {overviewHeading?.(compactHome?{...overviewContext,placement:'planning'}:overviewContext)}
  {!hideTitle&&!stage&&checkpointDetails}
  {flowBelowForecast?extras:flow}
  {!ready&&!settling&&<p role="status" className="glance-status">{summary===null?c.missing:payload?.truncated?c.partial:c.missing}</p>}
  {terminalFigure}
  {!compactHome&&briefData}
  <section className="glance-future" data-testid="glance-future">
   <div className="glance-future-heading">{compactHome&&<h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>시간대별 출발편</h2>}<div role="group" aria-label={fc.title}>{([1,3,6] as const).map(hours=><button key={hours} aria-pressed={futureHours===hours} onClick={()=>{if(hours!==futureHours)trackAction(`ahead_${hours}`);setFutureHours(hours);}}>{fc.ahead} {hours} {fc.hours}</button>)}</div></div>
   {published&&lang==='ko'&&<GateDisclosure initialOpen key={day+scope} scope={scope} flights={data?.departures} period={day+' · 하루 전체'}/>}
   <div className="glance-future-cards">
    <article data-testid="glance-future-zones"><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{compactHome?'출발편이 가장 많은 구역':fc.zones}</h2>{future&&<p className="glance-window-time" data-testid="glance-zone-period"><span>{compactHome?'선택 시간':windowLabel} <b>{windowTime(future.start,future.end)}</b> <small>{compactHome?'KST':'(KST)'}</small></span></p>}{!future?<p>{pendingText??ic.unavailable}</p>:future.total===0?<p>{fc.none}</p>:<>
     <div className="glance-zone-leaders">{future.leaders.length?future.leaders.map(row=>{const cutoff=row.countries[1]?.flights??0,leading=row.countries.filter((country,index)=>index<2||country.flights===cutoff);return <div className="glance-zone-leader" key={`${row.building}-${row.side}`} data-zone={`${row.building}-${row.side}`}>
      <div className="glance-zone-main"><strong>{buildingNames[row.building]} {row.side==='WEST'?c.west:row.side==='CENTER'?c.center:c.east}</strong><span>{compactHome?<>전체 {future.total}편 중 {row.flights}편</>:<>{row.flights} {c.unit}</>} · <b>{integer.format(row.share)}%</b></span></div>
      {compactHome&&<div className="zone-share" aria-hidden="true"><i style={{width:Math.min(row.share,100)+'%'}}/></div>}
      {showZoneDetails&&<div className="glance-zone-destinations"><small>{zoneCopy.destinations}</small>{leading.map(country=><span key={country.country??'UNKNOWN'}>{country.country?countryLabel(country.country):dc.unknown} {country.flights} {c.unit}</span>)}</div>}
      {!compactHome&&<small className="glance-zone-peers">{zoneCopy.same} {buildingNames[row.building]} · {(['EAST','CENTER','WEST'] as const).filter(side=>side!==row.side).map(side=>`${side==='WEST'?c.west:side==='CENTER'?c.center:c.east} ${future.buildings[row.building][side]} ${c.unit}`).join(' · ')}</small>}
     </div>;}):<p>{c.unknown}</p>}</div>
     {compactHome?(future.leaders.length>1&&<span className="zone-tie">{ic.tie}</span>):<small className="glance-window-note">{compactCopy.basis}<br/>{zoneDenominator}{future.leaders.length>1?` · ${ic.tie}`:''}</small>}
     {showZoneDetails&&<details><summary>{compactCopy.zones}</summary><table><thead><tr><th>{ui.terminal}</th>{[c.west,c.center,c.east].map(side=><th key={side}>{side}</th>)}</tr></thead><tbody>{(['T1','CONCOURSE','T2'] as const).filter(building=>scope==='all'||scope===building).map(building=>{const counts=future.buildings[building];return <tr key={building}><th>{buildingNames[building]}<small>{counts.total} {c.unit}{counts.UNVERIFIED>0?` · ${c.unknown} ${counts.UNVERIFIED}`:''}</small></th>{(['WEST','CENTER','EAST'] as const).map(side=><td key={side}>{counts[side]} {c.unit}<small>{counts.total>0?`${integer.format(counts[side]/counts.total*100)}%`:'—'}</small></td>)}</tr>;})}</tbody></table><small>{fc.zoneBasis}</small></details>}{future.unknownBuilding>0&&<p>{fc.unplaced} {future.unknownBuilding} {c.unit}</p>}
    </>}</article>
    {(!compactHome||visibleGrowth.length>0)&&<article data-testid="glance-future-countries" className={compactHome?'kt-growth':undefined}><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{compactHome?'출발편이 늘어나는 나라':gc.title}</h2>{increase.status==='READY'&&<p className="glance-window-time" data-testid="glance-comparison-periods"><span>{compactHome?'선택 시간':gc.before} <b>{windowTime(increase.start,increase.middle)}</b></span>{' → '}<span>{compactHome?'다음 시간':gc.after} <b>{windowTime(increase.middle,increase.end)}</b>{!compactHome&&' (KST)'}</span></p>}{increase.status==='UNAVAILABLE'?<p role="status">{unavailableIncrease}</p>:increase.status==='MIDNIGHT'?<p role="status">{gc.midnight}</p>:<>
     <div className="glance-destination-growth">{visibleGrowth.length?visibleGrowth.map(row=>
      <div key={row.country} data-country={row.country}>
       <strong>{countryLabel(row.country)}</strong>
       <span>{row.before} → {compactHome?<b>{row.after}{c.unit}</b>:`${row.after} ${c.unit}`}</span>
       <b><CountChange delta={row.delta} format={fmt.format} lang={lang} unit={compactHome?c.unit:` ${c.unit}`}/></b>
      </div>):<p>{increase.beforeTotal+increase.afterTotal===0?availabilityCopy.zero:increase.unknown.before+increase.unknown.after>0?gc.uncertain:compactHome?'늘어난 해외 목적지가 없어요':gc.none}</p>}</div>
     {compactHome?null:<small className="glance-window-note">{gc.basis}{increase.leaders.length>1?` · ${ic.tie}`:''}</small>}
     {increase.unknown.before+increase.unknown.after>0&&<small>{gc.unknown} {increase.unknown.before} → {increase.unknown.after} {c.unit} · {gc.excluded}</small>}
     {!compactHome&&increaseRest.length>0&&<details><summary><span>{gc.more} <span data-disclosure-meta>({increase.rows.length})</span></span></summary><div className="glance-destination-growth">{increaseRest.map(row=><div key={row.country}><span>{countryLabel(row.country)}</span><span>{row.before} → {row.after} {c.unit}</span><b><CountChange delta={row.delta} format={fmt.format} lang={lang} unit={` ${c.unit}`}/></b></div>)}</div><small>{gc.known}</small></details>}
    </>}</article>}
   </div>
   {(!compactHome||!future)&&<p>{future?`${day} · ${scopeName} · ${compactCopy.basis}`:fc.closed}</p>}
   {future?.clipped&&<small>{fc.midnight}</small>}
   <details className="glance-context"><summary>{compactCopy.rules}</summary>{compactHome&&future?<><p>{day} · {scopeName} · 출발 예정 {future.total}편</p>{increase.status==='READY'&&<p>선택한 {futureHours}시간과 다음 {futureHours}시간의 출발편을 비교해요.</p>}</>:<><p>{fc.basis}</p><p>{gc.records}</p><p>{fc.zoneBasis}</p></>}</details>
  </section>
  <footer><span>{c.collected} · {settling?stampHold:stamp(payload?.retrievedAt)}</span><span>{c.monthTime} · {monthPending?stampHold:stamp(monthRequest.reply?.calculatedAt)}</span>{lang!=='ko'&&<a href="https://www.airport.kr/geomap/ap_ko/view.do" target="_blank" rel="noreferrer">{ui.map} ↗</a>}</footer>
 </Container>;
}
