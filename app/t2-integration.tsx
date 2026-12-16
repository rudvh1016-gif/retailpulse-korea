import { useEffect, useRef, useState } from 'react';
import type { MapFlight } from '../lib/airport-departure-map';
import { destinationOf } from '../lib/airport-destinations';
import { integrationDay, launchDay, numberChanges, routeBrief, t2Bulletin } from '../lib/t2-integration';
import { GlanceIcon } from './glance-icons';

type Props = {
  day: string;
  change: NonNullable<ReturnType<typeof integrationDay>>;
  departures?: MapFlight[];
  collected?: string | null;
  openSearch: () => void;
  chooseDate?: (day: string) => void;
};
const hour = (h: number) => String(h).padStart(2, '0');

export const t2Title = '대한항공·아시아나항공 통합';
export const t2Subtitle = '12월 17일(목)부터 체크인 카운터 변경';

export function T2Notice({onOpen}: {onOpen: () => void}) {
  return <button type="button" className="t2-notice" data-testid="t2-integration" aria-haspopup="dialog" onClick={onOpen}>
    <span className="t2-terminal" translate="no">T2</span>
    <span className="t2-label">
      <strong>{t2Title}</strong>
      <span>{t2Subtitle}</span>
    </span>
    <GlanceIcon name="right" size={18}/>
  </button>;
}

export function CounterGuide({change}: Pick<Props,'change'>) {
  return <>
    <p className="t2-airlines" translate="no">아시아나항공 OZ → 대한항공 KE</p>
    <div className="t2-period">12월 16일까지 <span>항공사별</span></div>
    <dl className="t2-former">
      <div><dt>대한항공</dt><dd>A·B·C·D</dd></div>
      <div><dt>아시아나항공</dt><dd>G·H·J</dd></div>
    </dl>
    <div className="t2-period">12월 17일(목)부터 <span>좌석 등급·노선별</span></div>
    <dl className="t2-counters">
      <div>
        <dt>일등석·프레스티지석<small>대상 우수회원(모닝캄 등)·교통약자</small></dt>
        <dd><strong>A~D</strong><small>1번 출국장 방면</small></dd>
      </div>
      <div>
        <dt>일반석<small>미주·동남아·중국</small></dt>
        <dd><strong>D·F</strong><small>1번 출국장 방면</small></dd>
      </div>
      <div>
        <dt>일반석 · 그 외 노선<small>일본·대양주·유럽·동북아 등</small></dt>
        <dd><strong>G~J</strong><small>2번 출국장 방면</small></dd>
      </div>
    </dl>
    <div className="t2-shared">
      <GlanceIcon name="info" size={18}/>
      <div><b>D 카운터</b>는 상위 좌석과 일반석 공용
        <p>세부 창구는 항공사 안내나 공항 전광판에서 확인하세요.</p>
      </div>
    </div>
    {(change.preview || change.early) && <div className="t2-opening">
      <span>2번 출국장 <b>05:00</b> 조기 개장 예정</span>
      <small>12월 17~19일, 23~26일</small>
    </div>}
  </>;
}

export function NumberGuide({day}: {day: string}) {
  const [open,setOpen] = useState(false);
  const guide = useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if (open) guide.current?.scrollIntoView({block:'nearest'});
  },[open]);
  return <details ref={guide} className="t2-numbers" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>편명 변경표 <GlanceIcon name="down" size={15}/></summary>
    {open && <div role="region" aria-label="편명 변경표" tabIndex={0}>
      <table>
        <caption>12월 {day.slice(-2)}일 · 인천 출발<small>아시아나항공 공지 기준 · 실제 운항은 항공사 확인</small></caption>
        <thead><tr><th scope="col">이전</th><th scope="col">변경</th><th scope="col">도착지</th></tr></thead>
        <tbody>{numberChanges(day).map(({oz,ke,iata})=><tr key={oz}>
          <th scope="row">{oz}</th><td>{ke}</td><td>{destinationOf(iata)?.name ?? iata}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </details>;
}

export function T2Integration({ day, change, departures, collected, openSearch, chooseDate }: Props) {
  const routes = departures && routeBrief(day, departures);
  const { preview } = change;
  return <div className="t2-guide">
    <CounterGuide change={change}/>
    {!preview && <details className="t2-flights">
      <summary>대한항공 일본·유럽행 출발편 <GlanceIcon name="down" size={16}/></summary>
      {routes ? <>
        <p>출발 예정 {routes.count}편 · <strong>{routes.hours.map(h => hour(h)+'–'+hour(h+1)+'시').join(' · ')} {routes.hours.length > 1 ? '각 ' : ''}{routes.peak}편</strong> 최다</p>
        <p>{routes.sides.UNVERIFIED === routes.count ? '탑승구 미확인' :
          '탑승구 · 서편 '+routes.sides.WEST+'편 · 중앙 '+routes.sides.CENTER+'편 · 동편 '+routes.sides.EAST+'편 · 미확인 '+routes.sides.UNVERIFIED+'편'}</p>
        <small>T2 출발편 기준 · {collected} KST</small>
      </> : <p>출발편 집계 미확인</p>}
    </details>}
    {preview ? chooseDate && <button type="button" className="t2-action" onClick={() => chooseDate(launchDay)}>12월 17일 출발편 보기</button> :
      <button type="button" className="t2-action" onClick={openSearch}>이전 OZ 편명 검색</button>}
    <div className="t2-evidence">
      <a href={t2Bulletin} target="_blank" rel="noopener noreferrer">인천공항 수속 안내 ↗</a>
      <NumberGuide day={preview ? launchDay : day}/>
    </div>
  </div>;
}
