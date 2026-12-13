'use client';
import type {Lang} from './retailpulse-data';
import {FocusLiveData} from './airport-focus-live-data';
import {airportFocusCopy} from './airport-focus-copy';
import {HolidayList} from './airport-focus-preview';
import {PreparationArrivalLink} from './preparation-arrival-link';
import ArrivalAllowances from './arrival-allowances-preview';
import {allowanceFaq,TravelFaq} from './airport-travel-guides';
import {TravelAffiliateRecommendations} from './travel-affiliate-recommendations';
import './preparation-calendar.css';
export function AirportPreparation({lang}:{lang:Lang}){const copy=airportFocusCopy(lang);return <FocusLiveData><div className="airport-focus-shell airport-focus-operating"><div className="focus-detail kt-prep"><h1 data-heading="page"><span className="heading-marker" aria-hidden="true"/>{copy.prepare}</h1><p className="focus-lead">{copy.prepareHelp}</p><PreparationArrivalLink lang={lang}/><HolidayList lang={lang} full/><ArrivalAllowances lang={lang}/>{lang==='ko'&&<><TravelFaq items={allowanceFaq} id="arrival-allowance-faq"/><TravelAffiliateRecommendations/></>}<a className="focus-related" href={`/${lang}/airport-news`}>{copy.newsMore}</a></div></div></FocusLiveData>;}
