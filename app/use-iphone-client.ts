'use client';
import {useSyncExternalStore} from 'react';
import {isKoretailIPhone} from '../lib/personal-analytics';

// The app sets the marker once at document start. Match the server on hydration,
// then use the same app scope for the online client and the offline bundle.
const subscribe = () => () => {};
export function useIPhoneClient() {
  return useSyncExternalStore(subscribe, isKoretailIPhone, () => false);
}
