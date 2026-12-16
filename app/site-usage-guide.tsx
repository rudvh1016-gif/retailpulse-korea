import { passengerCopy } from "../lib/passenger-copy";
import type { Lang } from "./retailpulse-data";

const copy = {
  ko: {
    title: "이용 안내",
    intro: "근무할 터미널과 시간을 선택하면 근무 시간대의 출발편 수와 주요 목적지를 확인할 수 있습니다.",
    uses: [
      ["판매사원·식음료 매장 근무자", "내 근무 브리핑에서 출발편이 많은 시간을 확인하고, 근무 체크리스트로 상품과 비품을 점검합니다."],
      ["영업관리자·현장 관리자", "출발편 비교에서 기준 기간과 비교 기간을 지정하면 시간대·요일·터미널별 일평균을 볼 수 있습니다."],
      ["고객 안내·공항 운영 직원", "공항현황에서 출국장별 대기 시간을 확인합니다. 면세한도는 미리 준비에서 도착 국가를 선택한 뒤 해당 국가의 공식 안내를 확인하십시오."],
    ],
    methodTitle: "자료 해석 기준",
    method: "+는 신장, △는 역신장을 뜻합니다. 일평균은 자료가 있는 날만 계산합니다. MTD는 해당 월 1일부터 표시된 날짜까지의 집계입니다. 마감은 해당 월의 모든 날짜를 수집했다는 뜻입니다. 목적지 국가는 승객 국적이 아닙니다. 국가별 출국 여객 실적은 공항 전체 기준입니다.",
    updateTitle: "자료 갱신 시점",
    updates: "출국장 대기 시간은 관측 시각을, 승객 예보와 출발편은 수집 시각을 기준으로 합니다. 국가별 여객 실적은 인천공항의 월별 통계 발표 후 갱신합니다. 각 화면에 표시된 기준일과 포함 일수를 확인하십시오.",
    limit: "자료가 없으면 ‘확인 불가’로 표시합니다. 공항 자료로 매장 매출·적정 인원·재고 수량을 예측하지 않습니다.",
  },
  en: {
    title: "Who is this for, and how do I use it?",
    intro: "KORETAIL focuses on Incheon Airport flights, passenger trends and travel preparation.",
    uses: [
      ["Airport and duty-free staff", "Select a terminal and read expected departures, peak hours, departing flights and departure-hall waits together when preparing shifts and breaks."],


    ],
    methodTitle: "How to read the numbers",
    method: "We organize provider-published data by area, date and terminal. Current observations, official forecasts and historical actuals are different measures. Expected passengers are not queue counts; domestic-card activity is neither foreign spending nor total sales. Changes are calculated only when comparable periods and scopes are available.",
    updateTitle: "When is data updated?",
    updates: "We attempt collection of airport queues about every 15 minutes, airport passenger forecasts hourly, and flights/events on their source-specific schedules. Monthly and quarterly records follow provider publication. Provider refresh and KORETAIL collection are different: check both the observation and collection time.",
    limit: "Provider delays or outages can postpone an update. Last-known values keep their timestamps; missing data is marked unavailable. A number alone does not establish sales or actual workload.",
  },
  zh: {
    title: "适合谁用，怎么用？",
    intro: "为仁川机场工作人员提供今日状况与近期变化。先在机场一览查看今天，需要了解变化时再比较时段。",
    uses: [
      ["销售与餐饮门店员工", "在机场一览选择工作航站楼和日期。查看当天的出发航班、预计人数与等候情况，了解未来1、3、6小时哪些区域和目的地的出发航班较多。"],
      ["营业与现场管理人员", "在机场一览的比较标签中设置基准期和比较期的起止日期。按日均值查看时段、周末与航站楼差异，在各国趋势中分别查看月度旅客实绩和航班变化。"],
      ["旅客咨询与机场运营人员", "在机场现状查看时段、航站楼与等候情况。在提前准备查看各国节假日和目的地入境免税额度，向旅客提供建议前请确认官方来源及核实日期。"],
    ],
    methodTitle: "如何理解数字",
    method: "+表示增加，△表示减少。两段时期长度不同时，比较实际计入天数的日均值，而非总量。缺失日期不按0计算，请同时查看计入天数。占比下降不一定代表航班数减少。各国出境旅客为全机场官方月度实绩，与航班的逐日比较、各航站楼月度汇总范围不同。目的地国家不代表乘客国籍。请区分当前观测、官方预测和历史实绩，不要将航班数解读为门店客流或销售额。",
    updateTitle: "何时能看到新资料？",
    updates: "机场等候、预计人数和航班资料在各自定期采集后更新。时段比较仅使用已保存的完整记录，月度旅客资料在机场公社发布后更新。请同时查看页面的基准时间、采集时间和计入日期。",
    limit: "资料缺失时显示无法确认。节假日前后的差异不能证明是节假日造成的。公开资料仅供了解情况，不预测销售额、适当人员配置或库存数量。",
  },
  ja: {
    title: "誰が、どう使うと便利ですか？",
    intro: "KORETAILは仁川空港のフライト・旅客動向・旅行準備を中心に案内します。",
    uses: [["空港・免税店のスタッフ", "ターミナルを選び、予想出国者・ピーク時間・出発便・出国場の待ちを併せて確認し、勤務や休憩を準備します。"], ],
    methodTitle: "数字の読み方", method: "機関の公表資料を地域・日付・ターミナル別に整理します。現在観測、公式予測、過去実績は別の指標です。予想旅客数は待機人数ではなく、国内カード決済は外国人消費や全売上ではありません。対象・期間が比較可能な場合のみ増減を計算します。",
    updateTitle: "いつ更新されますか？", updates: "空港の待ちは約15分ごと、空港の予想旅客は毎時、フライト・イベント等は資料別の定期収集を試みます。月次・四半期資料は機関の公表後に更新します。提供元の更新とKORETAILの収集は別なので、観測と取得の時刻を確認してください。",
    limit: "提供元の遅延や障害で更新が遅れることがあります。最後に確認した値には時刻を残し、資料がない場合は確認不可と表示します。数字だけで売上や現場の業務量を断定しないでください。",
  },
};

function ReadingParagraphs({ text }: { text: string }) {
  const sentences = text.split(/(?<=[.!?。])\s*/).filter(Boolean);
  const paragraphs = sentences.reduce<string[]>((all, sentence, index) => {
    if (index % 2 === 0) all.push(sentence);
    else all[all.length - 1] += ` ${sentence}`;
    return all;
  }, []);
  const keywords = /(현재 관측|공식 예상|과거.*?실적|같은 대상·기간|관측 기준과 수집 시각|약 15분|every 15 minutes|Current observations|official forecasts|historical actuals|comparable periods and scopes|observation and collection time|当前观测|官方预测|历史实绩|約?15分|15分钟|観測と取得の時刻|現在観測|公式予測|過去実績)/gi;
  return <>{paragraphs.map((paragraph, index) => <p key={index}>{paragraph.split(keywords).map((part, at) => at % 2 ? <strong key={at}>{part}</strong> : part)}</p>)}</>;
}

export function SiteUsageGuide({ lang }: { lang: Lang }) {
  const t = copy[lang];
  const examples = { ko: "활용 예시", en: "Usage examples", zh: "使用示例", ja: "活用例" }[lang];
  const disclosureStyle = { minHeight: 44, boxSizing: "border-box" as const, padding: "12px 0", cursor: "pointer" };
  return <section className="site-usage-guide" aria-labelledby="site-usage-title">
    <h2 data-heading="section" id="site-usage-title"><span className="heading-marker" aria-hidden="true"/>{t.title}</h2>
    <p>{t.intro}</p>
    {lang==='ko'&&<details><summary style={disclosureStyle}>내 근무 설정</summary><p>업무와 응대 기록은 이 브라우저에만 남아요. 같은 조건의 최근 90일, 최대 60건까지 보관해요.</p>
    <p><a href={`/${lang}?insight=briefing#shift-records`}>이 기기의 근무 기록</a> · <a href={`/${lang}?insight=briefing#shift-alerts`}>근무 알림</a></p></details>}
    {lang==='ko'&&<a className="usage-briefing" href={`/${lang}?insight=briefing`}>
      <svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round"><path d="M8 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M8 3h8v4H8Z M8 14l3 3 5-6"/></svg>
      내 근무 브리핑<span aria-hidden="true">→</span>
    </a>}
    {(lang==='ko'||lang==='zh'||lang==='en')&&<details id="airport-usage-guide" data-testid="airport-usage-guide"><summary style={disclosureStyle}>{lang==='zh'?'仁川机场使用指南':lang==='en'?'Incheon Airport usage guide':'인천공항 이용 방법'}</summary>
      <dl>
        <div><dt><a href={`/${lang}`}>{lang==='zh'?'机场一览':lang==='en'?'Airport at a glance':'공항한눈에'}</a></dt><dd>{lang==='zh'?'查看今天的预计人数与出发航班，比较两段时期的时段、星期与航站楼变化':lang==='en'?'Check forecast people and departures, then compare hours, weekdays and terminals across two periods.':'출국장별 대기 시간과 시간대별 예상 승객 수를 확인합니다.'}</dd></div>
        <div><dt><a href={`/${lang}/airport`}>{lang==='zh'?'机场现状':lang==='en'?'Airport status':'공항현황'}</a></dt><dd>{lang==='zh'?'选择工作航站楼，查看出境大厅等候和各时段出发航班':lang==='en'?'Select a terminal to check departure-hall waits and hourly departures.':'근무 터미널을 선택해 출국장 대기와 시간대별 출발편을 확인합니다'}</dd></div>
        <div><dt><a href={`/${lang}/airport-countries`}>{lang==='zh'?'各国趋势':lang==='en'?'Route-country trends':'국가별 흐름'}</a></dt><dd>{lang==='zh'?'分别查看全机场各国月度旅客人数与各航站楼航班变化':lang==='en'?'View airport-wide monthly passengers by country separately from terminal flight changes.':'공항 전체의 국가별 월 여객과 터미널별 항공편 변화를 각각 확인합니다'}</dd></div>
        <div><dt><a href={`/${lang}/airport-prepare`}>{lang==='zh'?'提前准备':lang==='en'?'Prepare ahead':'미리 준비'}</a></dt><dd>{lang==='zh'?'查看各国节假日与目的地入境免税额度':lang==='en'?'Check country holidays and destination arrival allowances.':'국가별 휴일과 도착국 반입 면세한도를 확인합니다'}</dd></div>
      </dl>
    </details>}
    <details data-testid="usage-examples"><summary style={disclosureStyle}>{examples}</summary>
      <dl>{t.uses.map(([who, how]) => <div key={who}><dt>{who}</dt><dd>{how}</dd></div>)}</dl>
    </details>
    <h3 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{t.methodTitle}</h3>
    {lang==='ko'?<dl className="usage-key">
      <div><dt>출국장 예상 승객</dt><dd>환승객을 제외한 예상 인원입니다. 출국장 예고에는 내·외국인 구분이 없습니다.</dd></div>
      <div><dt>환승 포함</dt><dd>출국장 예고와 별도 환승 예고의 단순 합계입니다. {passengerCopy.noSum.ko}</dd></div>
    </dl>:<><p>{lang==='zh'?'机场一览中的预计人数为出境大厅预告与另列中转预告的简单合计。出境大厅预告不区分韩国人与外国人。':<>{passengerCopy.scope[lang]} · {passengerCopy.limitation[lang]}</>}</p><p>{passengerCopy.noSum[lang]}</p></>}
    <details data-testid="usage-method"><summary style={disclosureStyle}>{{ko:'집계 기준 보기',en:'Counting methodology',zh:'查看统计口径',ja:'集計基準を見る'}[lang]}</summary><ReadingParagraphs text={t.method}/>{lang==='ko'&&<p>연휴 전후의 차이에는 요일과 계절의 영향도 포함됩니다.</p>}</details>
    <details data-testid="usage-updates"><summary style={disclosureStyle}>{t.updateTitle}</summary>
      <ReadingParagraphs text={t.updates}/>
    </details>
    <p className="site-usage-limit">{t.limit}</p>
  </section>;
}
