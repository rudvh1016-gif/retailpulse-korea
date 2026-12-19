'use client';
import {useEffect} from 'react';
import {useAnalyticsConsent} from './analytics-consent';
import {analyticsAvailable, safeAnalyticsPath, trackFeature} from '../lib/personal-analytics';
import {watchFeature} from '../lib/feature-time';
import type {Feature} from '../lib/feature-catalog';

// Run in passive effects, after PageAnalytics has applied consent changes.
// Skip transient hydration defaults and Strict Mode's throwaway mount.
export function useFeatureTime(feature: Feature | undefined) {
  const {ready,enabled,briefing,permitted}=useAnalyticsConsent();
  const allowed=ready && enabled && permitted && (feature!=='briefing' || briefing);
  useEffect(()=>{
    if (!allowed || !feature || !analyticsAvailable() || !safeAnalyticsPath(location.pathname)) return;
    let stop:(()=>void)|undefined;
    const frame=requestAnimationFrame(()=>{ stop=watchFeature(feature,trackFeature); });
    return ()=>{ cancelAnimationFrame(frame); stop?.(); };
  },[feature,allowed]);
}
