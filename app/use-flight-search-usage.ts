'use client';
import {useLayoutEffect,useState} from 'react';
import {trackAction} from '../lib/personal-analytics';
import {flightSearchAttempt} from '../lib/flight-search-attempt';
import {useAnalyticsConsent} from './analytics-consent';

export function useFlightSearchUsage() {
  const {ready,enabled,permitted}=useAnalyticsConsent();
  const [attempt]=useState(()=>flightSearchAttempt(trackAction));
  const allowed=ready && enabled && permitted;
  useLayoutEffect(()=>attempt.reset,[attempt,allowed]);
  return allowed ? attempt : undefined;
}
