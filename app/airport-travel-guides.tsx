import Link from 'next/link';
import { airportTravelGuideSlugs } from './seo-config';
import type { AirportTravelSnapshot } from '../lib/airport-travel-snapshot';
import { CHECKPOINT_OFFICIAL_WAIT_URLS } from '../lib/airport-home-wait';
import './airport-travel-guide.css';

export type TravelGuideSlug=typeof airportTravelGuideSlugs[number];

export const travelGuideMetadata={
 'departure-wait': {title:'인천공항 출국장 대기 가이드',description:'인천공항 T1·T2 출국장 대기시간을 읽는 법, 보안검색·출국심사 범위와 공항 공식 실시간 안내를 정리했습니다.'},
 'monthly-passengers': {title:'월별 인천공항 여객 통계',description:'인천공항 공식 월별 출국 여객 실적과 노선별 전월 비교를 읽는 법을 확인하세요. 공항 전체 집계와 일평균 기준을 함께 설명합니다.'},
} as const;

export const allowanceFaq=[
 {question:'한국 면세점에서 산 물건도 입국할 때 신고하나요?',answer:'도착지 세관은 해외에서 산 물건과 면세점에서 산 물건을 현지 반입 기준에 따라 판단합니다. 한도를 초과하거나 신고 대상인 품목은 도착지의 신고 절차를 확인하세요.'},
 {question:'같은 나라에 가도 면세 한도가 달라질 수 있나요?',answer:'거주자 여부, 나이, 해외 체류 시간, 품목에 따라 적용되는 기준이 달라질 수 있습니다. 국가별 항목의 적용 조건과 세관 원문을 함께 확인하세요.'},
 {question:'가족이 함께 입국하면 한도를 합쳐도 되나요?',answer:'개인 한도를 다른 여행자에게 넘기거나 합산할 수 있는지는 국가와 품목에 따라 다릅니다. 한 사람이 사용할 상품이라면 도착지 세관의 개인별 적용 기준과 신고 조건을 먼저 확인하세요.'},
];

export function TravelFaq({items,id}:{items:readonly {question:string;answer:string}[];id:string}) {
 return <section className="arrival-guide-faq" aria-labelledby={id}>
  <h2 data-heading="section" id={id}><span className="heading-marker" aria-hidden="true"/>자주 하는 질문</h2>
  {items.map(({question,answer})=><details key={question}><summary>{question}</summary><p>{answer}</p></details>)}
 </section>;
}

const waitFaq=[
 {question:'출국장 대기시간에 체크인도 포함되나요?',answer:'공항 출국장 안내는 출국장 진입부터 보안검색과 출국심사를 마칠 때까지의 예상 시간입니다. 수하물 위탁과 탑승구 이동에 필요한 시간은 별도로 잡아야 합니다.'},
 {question:'0분이나 60+는 어떻게 읽나요?',answer:'0분 표시는 출국장 운영 여부를 함께 확인해야 합니다. 60+는 60분 이상이라는 뜻이며 정확한 종료 시각을 뜻하지 않습니다.'},
 {question:'공항에 몇 시까지 가야 하나요?',answer:'항공사가 안내하는 체크인, 수하물 위탁, 탑승 마감 시각을 먼저 확인하세요. 공항까지의 이동 시간과 출국장 대기, 탑승구 이동 시간을 따로 고려하면 어느 구간에 여유가 필요한지 알 수 있습니다.'},
];
const monthlyFaq=[
 {question:'국가별 여객 수는 그 나라 국적의 사람 수인가요?',answer:'노선의 상대 공항이 위치한 나라로 묶은 숫자입니다. 출발 여객을 집계하므로 방문 목적, 국적, 관광객 수를 알 수 없습니다.'},
 {question:'왜 월 합계와 하루 평균의 증감이 다른가요?',answer:'월 합계는 달의 길이에 영향을 받습니다. 일평균은 월 합계를 그 달의 일수로 나눈 값이어서 길이가 다른 두 달을 비교할 때 함께 볼 수 있습니다.'},
 {question:'이번 달이 목록에 없으면 여객 수가 0명인가요?',answer:'공식 집계가 공개된 월부터 표시합니다. 아직 공개되지 않았거나 비교할 수 없는 값은 0으로 채우지 않습니다.'},
];

const officialMonthly='https://www.airport.kr/fsmFsn/co_ko/statisticCategoryOfLocal.do?nvgSe=&arplnSe=&pas=&bag=&terminalId=&areaSe=&stYear=2026&stMonth=11&edYear=2026&edMonth=11';
const fmt=new Intl.NumberFormat('ko-KR');

function MonthlyPassengerGuide({routes}:{routes:AirportTravelSnapshot['routes']}) {
 return <>
  {routes&&<section aria-labelledby="guide-latest-month">
   <h2 data-heading="section" id="guide-latest-month"><span className="heading-marker" aria-hidden="true"/>최근 공식 노선별 실적</h2>
   <table>
    <caption>{routes.month} 인천공항 출국 여객 상위 노선 국가</caption>
    <thead><tr><th scope="col">노선 국가</th><th scope="col">{routes.month} 출국</th>{routes.previousMonth&&<th scope="col">{routes.previousMonth} 출국</th>}</tr></thead>
    <tbody>{routes.rows.map(row=><tr key={row.label}><th scope="row">{row.label}</th><td>{fmt.format(row.departures)}명</td>
     {routes.previousMonth&&<td>{row.previousDepartures===null?'비교 자료 없음':fmt.format(row.previousDepartures)+'명'}</td>}</tr>)}</tbody>
   </table>
   <p>공식 API 수집 <time dateTime={routes.checkedAt}>{routes.checkedAt.slice(0,10)} UTC</time></p>
  </section>}
  <section aria-labelledby="guide-monthly-example">
   <h2 data-heading="section" id="guide-monthly-example"><span className="heading-marker" aria-hidden="true"/>10월보다 11월 출국객이 줄었는데 일평균은 늘었어요</h2>
   <p>2026년 11월 인천공항 출발 여객은 3,331,043명으로 10월 3,413,398명보다 적었습니다. 31일인 10월과 30일인 11월을 하루 단위로 보면 110,110명에서 111,035명으로 늘었습니다.</p>
   <p>11월 노선별 출발 실적은 일본 961,051명, 중국 624,625명, 베트남 306,459명, 미국 261,639명이었습니다. 모두 인천공항 전체 수치입니다.</p>
   <ul><li><a href={officialMonthly}>인천공항 공식 지역별 통계</a> · <time dateTime="2026-12-07">2026년 12월 7일 확인</time></li>
    <li><a href="https://www.data.go.kr/data/15095071/openapi.do">공공데이터포털 노선별 여객 통계 API</a></li></ul>
  </section>
  <TravelFaq items={monthlyFaq} id="monthly-passengers-faq"/>
 </>;
}

function DepartureWaitGuide() {
 return <>
  <section aria-labelledby="guide-wait-scope">
   <h2 data-heading="section" id="guide-wait-scope"><span className="heading-marker" aria-hidden="true"/>출국장 대기시간에 포함되는 구간</h2>
   <p>공항 안내의 대기시간은 출국장 입구에서 보안검색을 거쳐 출국심사를 마치기까지 걸리는 예상 시간입니다. 항공사 카운터나 수하물 위탁 줄, 탑승구까지의 이동 시간은 일정에서 별도로 고려하세요.</p>
   <p>공동운항편은 예약 화면에서 본 항공사와 실제 운항 항공사가 다를 수 있습니다. 전자항공권이나 공항 출발 시간표에서 이용 터미널을 확인하면 해당 출국장의 대기시간을 비교할 수 있습니다.</p>
   <ul><li><a href={CHECKPOINT_OFFICIAL_WAIT_URLS.T1}>인천공항 T1 실시간 출국장 대기</a></li>
    <li><a href={CHECKPOINT_OFFICIAL_WAIT_URLS.T2}>인천공항 T2 실시간 출국장 대기</a></li>
    <li><a href="https://business.airport.kr/ap_ko/886/subview.do">인천공항 공식 출국 절차</a></li></ul>
  </section>
  <section aria-labelledby="guide-wait-clock">
   <h2 data-heading="section" id="guide-wait-clock"><span className="heading-marker" aria-hidden="true"/>관측 시각과 출국장 운영 상태</h2>
   <p>KORETAIL은 숫자 옆에 한국시간 관측 시각을 표시합니다. 20분이 넘었거나 최신 수집 여부를 확인할 수 없으면 지난 관측으로 표시합니다. 출국 직전에는 공항 공식 화면에서 대기시간과 출국장 운영 상태를 함께 확인하세요.</p>
   <p>출국객 예보는 시간대별 예상 인원입니다. 같은 시간대라도 출국장 운영 상황에 따라 실제 대기시간이 달라질 수 있습니다.</p>
  </section>
  <TravelFaq items={waitFaq} id="departure-wait-faq"/>
 </>;
}

export function AirportTravelGuide({slug,routes}:{slug:TravelGuideSlug;routes?:AirportTravelSnapshot['routes']}) {
 const guide=travelGuideMetadata[slug];
 return <main className="airport-travel-guide">
  <header><Link href="/ko">KORETAIL</Link><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{guide.title}</h1><p>{guide.description}</p></header>
  {slug==='departure-wait'?<DepartureWaitGuide/>:<MonthlyPassengerGuide routes={routes}/>}
  <nav className="airport-travel-links" aria-label="인천공항 여행 정보">
   <Link href="/ko/airport">인천공항 현황</Link>
   <Link href="/ko/airport-prepare#arrival-allowances">국가별 입국 면세 한도</Link>
   {slug==='departure-wait'?<Link href="/ko/airport-guides/monthly-passengers">월별 여객 통계</Link>:<Link href="/ko/airport-guides/departure-wait">출국장 대기 가이드</Link>}
  </nav>
 </main>;
}
