'use client';
import {useMemo} from 'react';
import {useAirportFocusData} from './airport-focus-data';
import {useAirportPassengerStats} from './airport-passenger-stats-client';
import {mergeBriefHolidays,planningHolidays} from '../lib/holiday-flight-brief';
import holidays from '../data/airport-focus-preview/holidays-summary.json';

export function useBriefHolidays(){
 const {calendarEvents,calendarReplacementScopes}=useAirportFocusData();
 return useMemo(()=>mergeBriefHolidays(holidays.events,calendarEvents,calendarReplacementScopes),[calendarEvents,calendarReplacementScopes]);
}

// Use the same event IDs in both places. Only the home preview skips dates
// already shown in the briefing. The full calendar always retains those dates.
export function useBriefPlan(enabled=true){
 const {asOf}=useAirportFocusData();
 const events=useBriefHolidays();
 const {reply}=useAirportPassengerStats(enabled&&asOf?asOf.slice(0,7):null);
 if(!enabled||!asOf)return null;
 const anchor=new Date(asOf+'T00:00:00Z'),weekday=(anchor.getUTCDay()+6)%7;
 const weekStart=new Date(anchor);weekStart.setUTCDate(anchor.getUTCDate()+7-weekday);
 const weekEnd=new Date(weekStart);weekEnd.setUTCDate(weekStart.getUTCDate()+6);
 const iso=(date:Date)=>date.toISOString().slice(0,10);
 const counts=new Map((reply?.current.ROUTE_COUNTRY_PASSENGERS?.rows??[]).filter(row=>!row.aggregate&&row.departures!==null).map(row=>[row.label,row.departures!]));
 const weeks=planningHolidays(events,iso(weekStart),iso(weekEnd),asOf,counts);
 return {weekStart,weekEnd,weeks,events,asOf};
}
