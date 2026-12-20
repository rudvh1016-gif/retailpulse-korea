import {formatChangeRate, formatCountChange, type RateLang} from './change-rate';

export function destinationDelta(flights:number, previous:number|undefined, lang:RateLang) {
  if (previous === undefined) return '';
  const delta=flights-previous;
  if (!delta) return {ko:'변동 없음',en:'No change',zh:'持平',ja:'増減なし'}[lang];
  const unit={ko:'편',en:Math.abs(delta)===1?' flight':' flights',zh:'班',ja:'便'}[lang];
  const amount=formatCountChange(delta,new Intl.NumberFormat(lang).format,true)+unit;
  if (!previous) return amount+'('+{ko:'전일 0편',en:'0 yesterday',zh:'前日0班',ja:'前日0便'}[lang]+')';
  const rate=delta/previous*100;
  return amount+'('+(Math.abs(rate)<0.5?(delta>0?'+<1%':'△ <1%'):formatChangeRate(rate))+')';
}
