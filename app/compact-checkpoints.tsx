import {queueHeat,type QueueHeatReading} from '../lib/airport-queue-heat';
import {displayedQueueMinutes,isLongWait,selectQueueRepresentatives} from '../lib/airport-queue-representatives';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import {kstNowIsoOf} from '../lib/kst';
import {GlanceIcon} from './glance-icons';

type Reading=QueueHeatReading&{waitingCount?:number|null};
const label=(r:Reading)=>friendlyCheckpointName(r.zone,'ko').replace(/^출국장 /,'');
function minutes(r:Reading) {
  const m=displayedQueueMinutes(r);
  return m===null?'—':m+(r.waitTimeRaw?.trim()==='60+'?'+':'')+'분';
}

export function CompactCheckpoints({terminal,rows,now}:{terminal:'T1'|'T2';rows:Reading[];now:number}) {
  const {items,equal,count}=selectQueueRepresentatives(rows,now,{positiveOnly:true});
  const short=items.at(-1),long=items[0];
  const times=new Set(items.map(item=>item.row.observedAt));
  const render=(row:Reading)=> <span data-wait-alert={isLongWait(displayedQueueMinutes(row))||undefined}><b>{label(row)}</b> {minutes(row)}</span>;
  return <details className="kt-terminal">
    <summary>
      <span>{terminal}{times.size===1&&<time dateTime={long.row.observedAt}>{kstNowIsoOf(long.row.observedAt).slice(11,16)}</time>}</span>
      {count>1&&!equal&&short?<>{render(short.row)}{render(long.row)}</>:
        <span className="kt-single" data-wait-alert={isLongWait(long?.minutes)||undefined}>{!count?'비교할 최근 관측 없음':equal?count+'곳 모두 '+minutes(long.row):label(long.row)+' '+minutes(long.row)+'만 확인'}</span>}
      <GlanceIcon name="down" size={16}/>
    </summary>
    <div className="kt-wait-list">
      {[...rows].sort((a,b)=>label(a).localeCompare(label(b),'ko',{numeric:true})).map((row,i)=>{
        const {state}=queueHeat(row,now);
        const fresh=state==='current'||state==='unverified';
        const status=fresh?minutes(row):state==='zero'?'운영 확인':state==='closed'?'미운영':state==='stale'?'지난 관측':'미확인';
        return <div key={row.zone+i} data-wait-alert={fresh&&isLongWait(displayedQueueMinutes(row))||undefined}><b>{label(row)}</b><span>{status}</span>
          <small>{fresh&&row.waitingCount!=null?row.waitingCount.toLocaleString('ko-KR')+'명':'—'}</small></div>;
      })}
    </div>
    <p>같은 시간이면 대표 한 곳을 표시해요. 0분은 운영 여부를 확인해 주세요.</p>
  </details>;
}
