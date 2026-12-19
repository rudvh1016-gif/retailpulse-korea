import type {BusinessPreferences} from './business-preferences';
import type {IndustryId} from './industry-ids';
import {readSlot, shiftSlots} from './shift-presets';

export type StaffBriefing = {
  area:'T1'|'pier'|'T2';
  period:'open'|'mid'|'close';
  preferences:BusinessPreferences;
  industry:IndustryId|null;
  configured:boolean;
};

// Only these nine combinations are meaningful. The native app supplies no
// private hours or notes. Never infer hours from another shift or terminal.
export function staffBriefing(url:URL):StaffBriefing|null {
  if (!/^\/(ko|en|ja|zh)\/?$/.test(url.pathname) || url.searchParams.get('insight')!=='briefing'
    || url.searchParams.has('via')) return null;
  const match=/^#staff=(T1|pier|T2)\.(open|mid|close)$/.exec(url.hash);
  if (!match) return null;
  const area=match[1] as StaffBriefing['area'], period=match[2] as StaffBriefing['period'];
  const hours=readSlot(shiftSlots[{open:0,mid:1,close:2}[period]]);
  return {
    area,period,industry:null,configured:hours!==null,
    preferences:{version:1,place:'airport',terminal:area==='T2'?'T2':'T1',side:null,hours},
  };
}
