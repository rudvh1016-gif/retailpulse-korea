import type { Lang } from './retailpulse-data';
import type { AirportTravelSnapshot } from '../lib/airport-travel-snapshot';
import { friendlyCheckpointName } from '../lib/airport-today-summary';
import './airport-travel-guide.css';

const copy = {
 ko:{title:'공항 전체 최근 자료',passengers:'예상 출국객',flights:'출발 예정편',records:'수집된 출발편',wait:'출국장 대기',rate:'신라 인터넷 면세환율',routes:'최근 월별 출국 여객',forecast:'공식 예보',schedule:'공식 일정',recorded:'잠정 집계',currentWait:'최근 관측',pastWait:'지난 관측',zero:'0분 표시 · 운영 여부 확인',past:'지난 자료',checked:'확인',people:'명',planes:'편',minutes:'분',currency:'원',guides:'출국 준비',allowances:'국가별 입국 면세 한도',waitGuide:'출국장 대기 가이드',monthly:'월별 여객 통계'},
 en:{title:'Latest airport-wide figures',passengers:'Forecast departures',flights:'Scheduled departures',records:'Recorded departures',wait:'Departure hall wait',rate:'Shilla online duty-free rate',routes:'Monthly departing passengers',forecast:'Official forecast',schedule:'Official schedule',recorded:'Provisional count',currentWait:'Recent observation',pastWait:'Past observation',zero:'0 min shown · check opening',past:'Past data',checked:'Checked',people:' people',planes:' flights',minutes:' min',currency:' KRW',guides:'Prepare for departure',allowances:'Destination duty-free allowances',waitGuide:'Departure hall waits',monthly:'Monthly passenger statistics'},
 zh:{title:'全机场最新数据',passengers:'预计出境旅客',flights:'计划出发航班',records:'已记录的出发航班',wait:'出境区等候',rate:'新罗网上免税汇率',routes:'近期月度出境旅客',forecast:'官方预测',schedule:'官方计划',recorded:'临时统计',currentWait:'近期观测',pastWait:'较早观测',zero:'显示0分钟 · 请确认运营',past:'历史数据',checked:'确认',people:'人',planes:'班',minutes:'分钟',currency:'韩元',guides:'出行准备',allowances:'目的地入境免税额度',waitGuide:'出境区等候指南',monthly:'月度旅客统计'},
 ja:{title:'空港全体の最新データ',passengers:'予想出国者数',flights:'出発予定便',records:'収集済み出発便',wait:'出国場の待ち時間',rate:'新羅オンライン免税レート',routes:'直近の月間出国旅客数',forecast:'公式予測',schedule:'公式予定',recorded:'暫定集計',currentWait:'直近の観測',pastWait:'過去の観測',zero:'0分表示・運営状況を確認',past:'過去のデータ',checked:'確認',people:'人',planes:'便',minutes:'分',currency:'ウォン',guides:'出国の準備',allowances:'到着地の免税枠',waitGuide:'出国場の待ち時間',monthly:'月間旅客統計'},
} as const;

export function AirportTravelOverview({lang,snapshot,today,now}:{
 lang:Lang;snapshot:AirportTravelSnapshot|null;today:string;now:number;
}) {
 const t=copy[lang], number=new Intl.NumberFormat(lang);
 const country=new Intl.DisplayNames(lang,{type:'region'});
 const dateTime=new Intl.DateTimeFormat(lang,{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const stamp=(value:string)=><time dateTime={value}>{dateTime.format(new Date(value))} KST</time>;
 const note=(day:string,checkedAt:string,basis:string)=><><time dateTime={day}>{day}</time> · {day!==today&&<>{t.past} · </>}{basis} · {t.checked} {stamp(checkedAt)}</>;
 const {passengers,flights,wait,routes,rate}=snapshot??{};
 const previousRate=rate&&rate.day<today?rate:null;
 const hasFigures=Boolean(passengers||flights||wait||routes||previousRate);
 const airport='/'+lang+'/airport';
 const routeHref=lang==='ko'?'/ko/airport-guides/monthly-passengers':'/'+lang+'/airport-countries?mode=passengers#airport-route-passengers';
 const waitHref=lang==='ko'?'/ko/airport-guides/departure-wait':airport;
 return <section className="airport-travel-overview" aria-label={t.title} data-testid="airport-travel-overview">
  {hasFigures&&<><h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>{t.title}</h2><dl className="travel-overview-metrics">
   {passengers&&<div><dt><a href={airport}>{t.passengers}</a></dt><dd><strong>{number.format(passengers.value)}{t.people}</strong>
    <small>{note(passengers.day,passengers.checkedAt,t.forecast)}</small></dd></div>}
   {flights&&<div><dt><a href={airport}>{flights.basis==='OFFICIAL_DEPARTURE_SCHEDULE'?t.flights:t.records}</a></dt>
    <dd><strong>{number.format(flights.value)}{t.planes}</strong><small>{note(flights.day,flights.checkedAt,flights.basis==='OFFICIAL_DEPARTURE_SCHEDULE'?t.schedule:t.recorded)}</small></dd></div>}
   {wait&&<div><dt><a href={waitHref}>{t.wait}</a></dt>
    <dd><strong>{wait.value===0?t.zero:<>{wait.terminal} {friendlyCheckpointName(wait.zone,lang)} {number.format(wait.value)}{wait.lowerBound?'+':''}{t.minutes}</>}</strong>
     <small>{wait.fresh&&wait.day===today&&now-Date.parse(wait.checkedAt)<=20*60_000?t.currentWait:t.pastWait} · {stamp(wait.checkedAt)}</small></dd></div>}
   {previousRate&&<div><dt><a href="https://www.shilladfs.com/estore/kr/ko/">{t.rate} · {t.past}</a></dt>
    <dd><strong>1 USD = {new Intl.NumberFormat(lang,{minimumFractionDigits:2,maximumFractionDigits:2}).format(previousRate.value)}{t.currency}</strong>
     <small><time dateTime={previousRate.day}>{previousRate.day}</time> · {t.checked} {stamp(previousRate.checkedAt)}</small></dd></div>}
   {routes&&<div><dt><a href={routeHref}>{t.routes}</a></dt>
    <dd><strong>{lang==='ko'?routes.rows[0].label:country.of(routes.rows[0].code)} {number.format(routes.rows[0].departures)}{t.people}</strong>
     <small><time dateTime={routes.month}>{routes.month}</time> · {t.checked} {stamp(routes.checkedAt)}</small></dd></div>}
  </dl></>}
  <nav aria-label={t.guides} className="airport-travel-links">
   <a href={waitHref}>{t.waitGuide}</a>
   <a href={routeHref}>{t.monthly}</a>
   <a href={'/'+lang+'/airport-prepare#arrival-allowances'}>{t.allowances}</a>
  </nav>
 </section>;
}
