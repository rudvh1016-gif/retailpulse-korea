'use client';
import {AirportFocusShell} from './airport-focus-shell';
import type {Lang} from './retailpulse-data';
import {AirportFocusData} from './airport-focus-data';
import {useOfficialCalendar} from './official-calendar-client';
import {useLiveSummary} from './live-summary';
import {airportFocusCopy} from './airport-focus-copy';
import {HolidayList} from './holiday-list';
import {PreparationArrivalLink} from './preparation-arrival-link';
import ArrivalAllowances from './arrival-allowances-preview';
import {allowanceFaq,TravelFaq} from './airport-travel-guides';
import {TravelAffiliateRecommendations} from './travel-affiliate-recommendations';
import './preparation-calendar.css';
export function AirportPreparation({lang}:{lang:Lang}){const copy=airportFocusCopy(lang);const summary=useLiveSummary(),calendar=useOfficialCalendar();
 return <AirportFocusData.Provider value={{...calendar,asOf:summary?.todayKst??'',trends:[],checkedAt:null,preview:false,failed:summary===null}}><AirportFocusShell><div className="focus-detail kt-prep"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{copy.prepare}</h1><p className="focus-lead">{copy.prepareHelp}</p><PreparationArrivalLink lang={lang}/><HolidayList lang={lang} full/><ArrivalAllowances lang={lang}/>{lang==='ko'&&<><TravelFaq items={allowanceFaq} id="arrival-allowance-faq"/><TravelAffiliateRecommendations/></>}<a className="focus-related" href={`/${lang}/airport-news`}>{copy.newsMore}</a></div></AirportFocusShell></AirportFocusData.Provider>;}
