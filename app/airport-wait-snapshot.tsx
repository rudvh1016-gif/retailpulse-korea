import {glanceLongestWait} from '../lib/airport-glance';
import {friendlyCheckpointName} from '../lib/airport-today-summary';
import {kstNowIsoOf} from '../lib/kst';
import type {QueueHeatReading} from '../lib/airport-queue-heat';
import {GlanceIcon} from './glance-icons';

export function AirportWaitSnapshot({rows,terminal,now}:{
  rows:QueueHeatReading[];
  terminal:'all'|'T1'|'T2';
  now:number;
}) {
  const terminals=terminal==='all'?['T1','T2']:[terminal];
  return <section className="flow-waits" aria-label="출국장 대기 시간">
    <div className="flow-card-head">
      <h2 data-heading="section"><span className="heading-marker" aria-hidden="true"/>출국장 대기 시간</h2>
      <a href="#airport-checkpoints-title">전체 보기<GlanceIcon name="right" size={15}/></a>
    </div>
    <p>터미널별 가장 긴 대기 · 관측 시각 기준</p>
    <div className="flow-wait-grid">
      {terminals.map(code=>{
        const entry=glanceLongestWait(rows.filter(row=>row.terminal===code),now);
        return <a key={code} href="#airport-checkpoints-title">
          <span className="departure-terminal" data-terminal={code}>{code}</span>
          {entry?<><strong>{friendlyCheckpointName(entry.row.zone,'ko')}</strong>
            <b>{entry.minutes}{entry.row.waitTimeRaw?.trim()==='60+'?'+':''}<small>분</small></b>
            <time dateTime={entry.row.observedAt}>{kstNowIsoOf(entry.row.observedAt).slice(11,16)} 관측</time></>
            :<span className="flow-unavailable">상세 현황 보기</span>}
        </a>;
      })}
    </div>
  </section>;
}
