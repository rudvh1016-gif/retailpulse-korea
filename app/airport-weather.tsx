'use client';
import {weatherReading, verifyWeather} from '../lib/airport-weather-reading.mjs';
import {useEffect,useState} from 'react';
import type { Lang } from './retailpulse-data';
import type {AirportMetarSnapshot} from '../lib/airport-metar-store';
// Styles are supplied by the existing global CSS, so Node renderers can import this component.
const styles={"body":"airport-weather-body","basis":"airport-weather-basis","metrics":"airport-weather-metrics","details":"airport-weather-details"};

const airportPage='https://amo.kma.go.kr/weather/airport.do?icaoCode=RKSI';
function WeatherMark({sky}:{sky:'clear'|'cloudy'|'rain'|'snow'|'mixed'|'unknown'}){
  const cloud=<path d="M6.1 17.4a4.6 4.6 0 0 1-.7-9.15A6.85 6.85 0 0 1 18.65 9a4.2 4.2 0 1 1 .1 8.4Z" fill="#cddef4" stroke="#567cac" strokeWidth="1.45"/>;
  return <svg width="24" height="24" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
    {sky==='clear'?<><circle cx="12" cy="12" r="6" fill="#ffbd28" stroke="#ef950d" strokeWidth="1.2"/><path d="M12 1v2.3M12 20.7V23M1 12h2.3m17.4 0H23M4.2 4.2l1.65 1.65M18.15 18.15l1.65 1.65M4.2 19.8l1.65-1.65M18.15 5.85l1.65-1.65" stroke="#ef950d" strokeWidth="1.8"/></>:
      sky==='cloudy'?<g transform="translate(0 2)">{cloud}</g>:
      sky==='rain'||sky==='mixed'?<><g transform="translate(1 0) scale(.91)">{cloud}</g><path d="M7.4 18.8 6 21.6m11.8-2.8-1.4 2.8" stroke="#1573ef" strokeWidth="2"/><path d={sky==='mixed'?'M11 18v5m-2-4 4 3m-4 0 4-3':'M12 18.8l-1.4 3.6'} stroke="#1573ef" strokeWidth="1.6"/></>:
      sky==='snow'?<path d="M12 1.5v21M3 6.75l18 10.5M3 17.25l18-10.5M8.8 3.5 12 6.6l3.2-3.1M8.8 20.5l3.2-3.1 3.2 3.1M3.1 10.5l4.4-1.1-1.2-4.3m11.4 13.8-1.2-4.3 4.4-1.1M3.1 13.5l4.4 1.1-1.2 4.3M17.7 5.1l-1.2 4.3 4.4 1.1" stroke="#1573ef" strokeWidth="1.7"/>:
      <><path d="M8.7 13.1V5a3.3 3.3 0 0 1 6.6 0v8.1a5 5 0 1 1-6.6 0ZM12 16V8" stroke="currentColor" strokeWidth="1.8"/><circle cx="12" cy="17" r="2.4" fill="currentColor"/></>}
  </svg>;
}

const copy={
 ko:{ground:'인천공항 지상 관측 · RKSI',loading:'관측 자료 확인 중',stale:'오래된 관측',wind:'지상풍',temperature:'기온',observed:'관측 시각',retrieved:'조회 시각',details:'상세 정보',direction:'방향',dewpoint:'이슬점',visibility:'시정',source:'공식 출처',scope:'지상 관측이며 항공편의 안전을 판단하는 자료가 아닙니다.'},
 en:{ground:'Incheon Airport ground observation · RKSI',loading:'Checking stored observations',stale:'Older observation',wind:'Surface wind',temperature:'Temperature',observed:'Observed',retrieved:'Retrieved',details:'Details',direction:'Direction',dewpoint:'Dewpoint',visibility:'Visibility',source:'Official source',scope:'Ground observations do not establish route turbulence or flight safety.'},
 zh:{ground:'仁川机场地面观测 · RKSI',loading:'正在查看已保存观测',stale:'较早观测',wind:'地面风速',temperature:'气温',observed:'观测时间',retrieved:'获取时间',details:'详情',direction:'风向',dewpoint:'露点',visibility:'能见度',source:'官方来源',scope:'地面观测不能判断航路颠簸或飞行安全。'},
 ja:{ground:'仁川空港の地上観測 · RKSI',loading:'保存された観測を確認中',stale:'過去の観測',wind:'地上風速',temperature:'気温',observed:'観測時刻',retrieved:'取得時刻',details:'詳細',direction:'風向',dewpoint:'露点',visibility:'視程',source:'公式情報',scope:'地上観測から航路の乱気流や飛行の安全性は判断できません。'},
};
const locales={ko:'ko-KR',en:'en-US',zh:'zh-CN',ja:'ja-JP'};
function clock(value:string|null,lang:Lang){return value&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat(locales[lang],{timeZone:'Asia/Seoul',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))+' KST':'—';}
/** Browser reads stored data only. */
export function AirportWeather({ lang, compact=false }: { lang: Lang; compact?: boolean }) {
  const [snapshot,setSnapshot]=useState<AirportMetarSnapshot|null>(null);
  const [loading,setLoading]=useState(true),[now,setNow]=useState(0);
  useEffect(()=>{
    let active=true, busy=false, failures=0, lastRead=-Infinity;
    let controller:AbortController, timer:ReturnType<typeof setTimeout>;
    let saved:AirportMetarSnapshot|null=null, offset:number|undefined;
    const clockNow=()=>Date.now()+(offset??0);
    const refresh=async()=>{
      if(!active||busy||document.hidden)return;
      busy=true;
      lastRead=Date.now();
      clearTimeout(timer);
      controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),8000);
      try {
        const response=await fetch('/api/airport/weather',{signal:controller.signal,cache:'no-store'});
        if(!response.ok)throw Error('READ_FAILED');const body=await response.json();
        verifyWeather(body);
        // A cached bulletin cannot rewind the server clock and revive expired weather.
        const generated=Date.parse(body.generatedAt);
        const at=offset===undefined?generated:Math.max(generated,clockNow());
        if(!active)return;
        offset=at-Date.now();
        const reading=weatherReading(body,at);
        if(!reading||reading.kind==='previous')failures++;
        else failures=0;
        if(reading||!weatherReading(saved,at)){
          saved=body;
          setSnapshot(body);
        }
      }catch{failures++;}
      finally{
        clearTimeout(timeout);
        busy=false;
        if(active){
          const time=clockNow(), value=weatherReading(saved,time);
          setNow(time);
          setLoading(false);
          const delay=failures===1?5000:failures===2?30000:failures?300000:1800000;
          const boundary=Math.min(value?.until??Infinity,Math.floor(time/3600000+1)*3600000);
          timer=setTimeout(resume,Math.min(delay,boundary-time+1000));
        }
      }
    };
    function resume(){
      if(document.hidden||!active||busy)return;
      setNow(clockNow());
      clearTimeout(timer);
      const wait=5000-(Date.now()-lastRead);
      if(wait>0)timer=setTimeout(refresh,wait);
      else void refresh();
    }
    void refresh();
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('online',resume);
    return()=>{
      active=false;controller?.abort();clearTimeout(timer);
      document.removeEventListener('visibilitychange',resume);
      window.removeEventListener('online',resume);
    };
  },[]);
  const t=copy[lang],observation=snapshot?.observation;
  const current=snapshot?.status==='CURRENT'&&observation&&now<Date.parse(observation.observedAt)+90*60000;
  const state=loading?'LOADING':observation?current?'CURRENT':'STALE':'UNAVAILABLE';
  const number=(value:number|undefined)=>typeof value==='number'&&Number.isFinite(value)?value.toLocaleString(locales[lang],{maximumFractionDigits:3}):'—';
  const wind=observation?.measurements.meanWindSpeed,temp=observation?.measurements.airTemperature;
  if(compact){
    const point=weatherReading(snapshot,now);
    const observed=point?.kind==='observed',projected=point?.kind==='forecast';
    const condition=point?.condition,reading=point?.value??null;
    const display=reading===null?({ko:'확인 중',en:'Checking',zh:'确认中',ja:'確認中'}[lang]):(Math.round(reading*10)/10).toLocaleString('ko-KR')+'°C';
    const time=point?new Date(point.at+9*3600000).toISOString().slice(11,16):'';
    const symbol=condition==='rain'?'rain':condition==='snow'?'snow':condition==='mixed'?'mixed':
      condition==='clear'?'clear':condition==='cloudy'?'cloudy':'unknown';
    const label={clear:'맑음',cloudy:'구름',rain:'비',snow:'눈',mixed:'비와 눈',unknown:''}[symbol];
    const detail=point?time+' KST'+(projected?' 예보':' 관측'):'관측 자료 확인 중';
    const caption=['인천공항 날씨',label,reading===null?'':display,detail,'항공기상청에서 보기 (새 창)'].filter(Boolean).join(' · ');
    return <a className="glance-weather-entry" href={airportPage} rel="noopener noreferrer" target="_blank"
      aria-label={caption} title={caption} data-testid={observed?'glance-weather':projected?'glance-forecast':undefined}
      data-condition={symbol} data-weather={point?.kind??'missing'}>
      {point?.kind!=='previous'&&<WeatherMark sky={symbol}/>}
      <b>{display}</b>{projected&&<small>예보</small>}{point?.kind==='previous'&&<small>{time} 관측</small>}
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>
    </a>;
  }
  const title = { ko: '공항 날씨', en: 'Airport weather', zh: '机场天气', ja: '空港の天気' }[lang];
  const unavailable = {
    ko: '현재 인천공항 관측 날씨를 확인할 수 없습니다.',
    en: 'Current observed weather at Incheon Airport is unavailable.',
    zh: '目前无法确认仁川机场的实测天气。',
    ja: '現在の仁川空港の観測天気を確認できません。',
  }[lang];
  return <section className="airport-detail-section airport-weather" aria-labelledby="airport-weather-title" data-testid="airport-weather" data-state={state}>
    <div className="airport-detail-head"><h3 data-heading="subsection" id="airport-weather-title"><span className="heading-marker" aria-hidden="true"/>{title}</h3></div>
    <div className={styles.body} aria-live="polite">
    {!observation?<p className="airport-empty-line" role="status">{loading?t.loading:unavailable}</p>:<>
      <p className={styles.basis}>{t.ground}{!current?` · ${t.stale}`:''}</p>
      <dl className={styles.metrics}><div><dt>{t.wind}</dt><dd>{number(wind?.value)}{wind&&<small> {wind.unit==='[kn_i]'?'kt':wind.unit}</small>}</dd></div><div><dt>{t.temperature}</dt><dd>{number(temp?.value)}{temp&&<small> °C</small>}</dd></div></dl>
      <p className={styles.basis}>{t.observed} · <time dateTime={observation.observedAt}>{clock(observation.observedAt,lang)}</time></p>
      <p className={styles.basis}>{t.retrieved} · <time dateTime={snapshot!.retrievedAt??undefined}>{clock(snapshot!.retrievedAt,lang)}</time></p>
      <details className={styles.details}><summary>{t.details}</summary>
        <dl className={styles.metrics}>
          <div><dt>{t.direction}</dt><dd>{number(observation.measurements.meanWindDirection?.value)}{observation.measurements.meanWindDirection&&'°'}</dd></div>
          <div><dt>{t.dewpoint}</dt><dd>{number(observation.measurements.dewpointTemperature?.value)}{observation.measurements.dewpointTemperature&&' °C'}</dd></div>
          <div><dt>QNH</dt><dd>{number(observation.measurements.qnh?.value)}{observation.measurements.qnh&&' hPa'}</dd></div>
          <div><dt>{t.visibility}</dt><dd>{observation.measurements.prevailingVisibility?.qualifier==='ABOVE'?'>':observation.measurements.prevailingVisibility?.qualifier==='BELOW'?'<':''}{number(observation.measurements.prevailingVisibility?.value)}{observation.measurements.prevailingVisibility&&' m'}</dd></div>
        </dl><p className={styles.basis}>kt = knots · {t.scope}</p>
        <a href={snapshot!.sourceUrl} target="_blank" rel="noopener noreferrer">{t.source} · METAR</a>
      </details>
    </>}
    {!loading&&!observation&&snapshot?.status==='MISSING'&&snapshot.storage==='READY'&&<p className={styles.basis}>{({ko:'확인된 공항 관측값이 아직 없습니다.',en:'No confirmed airport observation is available yet.',zh:'尚无已确认的机场观测值。',ja:'確認済みの空港観測値はまだありません。'})[lang]} <a href={snapshot.sourceUrl} target="_blank" rel="noopener noreferrer">{t.source} · METAR ↗</a></p>}
    </div>
  </section>;
}
