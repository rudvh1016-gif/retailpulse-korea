'use client';
import {AirportFocusShell} from './airport-focus-shell';
import {MonthlyAirportScope} from './monthly-airport-scope';
import {AirportRouteCountryPassengers} from './airport-route-country-passengers';
import {useAirportHashReveal} from './use-airport-hash-reveal';
import {CountryBriefing,CountryTrends} from './airport-focus-preview';
import {useLiveSummary} from './live-summary';
import type {Lang} from './retailpulse-data';
import {airportFocusCopy} from './airport-focus-copy';
import {FocusLiveData} from './airport-focus-live-data';

function CountryContents({lang,date}:{lang:Lang;date:string|null}){
 useAirportHashReveal('airport-route-passengers');
 const copy=airportFocusCopy(lang);
 const today=useLiveSummary(date)?.todayKst??'',month=(date||today).slice(0,7);
 return <AirportFocusShell><div className="focus-detail">{lang!=='ko'&&lang!=='zh'&&lang!=='en'&&<h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{({ko:'T1 + T2 국가별 흐름',en:'T1 + T2 Route-country trends',zh:'T1 + T2 航线国家趋势',ja:'T1 + T2 路線国別の推移'})[lang]}</h1>}<MonthlyAirportScope lang={lang}/><p className="focus-lead">{copy.countriesHelp}</p>{month&&<><CountryBriefing lang={lang} month={month}/><AirportRouteCountryPassengers lang={lang} month={month} terminal="all"/></>}<CountryTrends full lang={lang}/></div></AirportFocusShell>;
}

export default function AirportCountryPassengerPanel({lang,date}:{lang:Lang;date:string|null}){
 return <FocusLiveData date={date}><CountryContents lang={lang} date={date}/></FocusLiveData>;
}
