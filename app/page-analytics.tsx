"use client";
import { useLayoutEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useChartFillRefresh } from './use-chart-fill-refresh';
import { useAnalyticsConsent } from './analytics-consent';
import { analyticsMenu, setAnalyticsConsent, trackPageView } from '../lib/personal-analytics';

function Measurement({pathname,tab}: {pathname:string; tab?:string|null}) {
  const viewed = useRef<string | null>(null);
  const { ready, enabled, briefing } = useAnalyticsConsent();
  // Update consent and the tag before passive effects record visible panels.
  useLayoutEffect(() => {
    if (!ready) return;
    const menu = analyticsMenu(pathname,tab);
    setAnalyticsConsent(enabled && !!menu, briefing, pathname, tab);
    // Re-enabling statistics on the same screen is not another navigation.
    if (menu && menu.path !== viewed.current) {
      viewed.current = enabled ? menu.path : null;
      if (enabled) trackPageView(pathname,tab);
    }
  }, [ready, enabled, briefing, pathname, tab]);
  return null;
}

const airportRoute = /^\/(ko|en|zh|ja)\/airport\/?$/;
// The airport section is React state and may differ from the initial deep link.
// Wait for the shell to restore it, so arrivals never counts as departures first.
export function AirportPageAnalytics({section}: {section:string}) {
  const pathname = usePathname();
  return pathname && airportRoute.test(pathname) ? <Measurement pathname={pathname} tab={section}/> : null;
}

export default function PageAnalytics() {
  useChartFillRefresh();
  const pathname = usePathname();
  const query = useSearchParams();
  if (!pathname || airportRoute.test(pathname)) return null;
  const tab = query?.get(/\/airport-countries\/?$/.test(pathname) ? 'mode' : 'insight');
  return <Measurement pathname={pathname} tab={tab}/>;
}
