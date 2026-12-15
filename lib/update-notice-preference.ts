export const UPDATE_NOTICE_TITLE = {ko:'달라진 점',en:'What’s new',zh:'更新内容',ja:'更新内容'} as const;
// A new notice must not inherit the previous release's dismiss/snooze choice.
export const UPDATE_NOTICE_VERSION = 'november-passengers-20261207-v1';
export const UPDATE_NOTICE_SESSION_KEY = `koretail-notice:${UPDATE_NOTICE_VERSION}:closed`;
export const UPDATE_NOTICE_UNTIL_KEY = `koretail-notice:${UPDATE_NOTICE_VERSION}:until`;
export const UPDATE_NOTICE_OPEN_EVENT = 'koretail:open-update-notice';
export const NOTICE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export function noticeDeadline(value:string|null,now:number):number|null {
  if(!value||!/^\d+$/.test(value))return null;
  const until=Number(value);
  return Number.isSafeInteger(until)&&until>now?until:null;
}

/** Arrive at the requested briefing without dismissing notices for future visits. */
export function isShiftShortcut(pathname:string,search:string) {
  if (!/^\/(ko|en|zh|ja)\/?$/.test(pathname)) return false;
  const params=new URLSearchParams(search);
  if (params.getAll('insight').length!==1 || params.get('insight')!=='briefing') return false;
  const via=params.getAll('via'),from=params.getAll('from');
  return (via.length===1 && ['qr','kakao','team'].includes(via[0]) && !from.length)
      || (!via.length && from.length===1 && from[0]==='airport');
}
