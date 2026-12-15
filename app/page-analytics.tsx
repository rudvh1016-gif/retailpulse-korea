"use client";
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { useChartFillRefresh } from './use-chart-fill-refresh';
import { useAnalyticsConsent } from './analytics-consent';
import { setAnalyticsConsent, trackPageView } from '../lib/personal-analytics';

/** Shared by all public pages; nothing is sent before the visitor's choice or browser default is known (app/analytics-consent.tsx) */
export default function PageAnalytics() {
  useChartFillRefresh();
  const pathname = usePathname();
  const viewed = useRef<string | null>(null);
  const { ready, enabled } = useAnalyticsConsent();
  useEffect(() => {
    if (!ready) return;
    setAnalyticsConsent(enabled);
    // Re-enabling statistics on the same screen is not another navigation.
    if (pathname !== viewed.current) {
      viewed.current = enabled ? pathname : null;
      if (enabled && pathname) trackPageView(pathname);
    }
  }, [ready, enabled, pathname]);
  return null;
}
