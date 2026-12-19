"use client";
import {useFeatureTime} from './use-feature-time';
import type {Feature} from '../lib/feature-catalog';
import { useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useChartFillRefresh } from './use-chart-fill-refresh';
import { useAnalyticsConsent } from './analytics-consent';
import { setAnalyticsConsent, trackPageView } from '../lib/personal-analytics';

/** Shared by all public pages; nothing is sent before the visitor's choice or browser default is known (app/analytics-consent.tsx) */
export default function PageAnalytics() {
  useChartFillRefresh();
  const pathname = usePathname();
  const standalone:Record<string,Feature> = {
    'airport-prepare':'prepare','airport-news':'news','travel-records':'records',
    'about':'about','more':'more','airport-guides/departure-wait':'wait_guide',
    'airport-guides/monthly-passengers':'month_guide',
  };
  useFeatureTime(standalone[pathname?.replace(/\/$/,'').split('/').slice(2).join('/') ?? '']);
  const viewed = useRef<string | null>(null);
  const { ready, enabled, briefing } = useAnalyticsConsent();
  // Apply the current choice before children record their first visible panel
  // in passive effects. No event from before consent needs a replay queue.
  useLayoutEffect(() => {
    if (!ready) return;
    setAnalyticsConsent(enabled, briefing);
    // Re-enabling statistics on the same screen is not another navigation.
    if (pathname !== viewed.current) {
      viewed.current = enabled ? pathname : null;
      if (enabled && pathname) trackPageView(pathname);
    }
  }, [ready, enabled, briefing, pathname]);
  return null;
}
