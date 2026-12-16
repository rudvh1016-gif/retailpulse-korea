import type { MapFlight } from '../lib/airport-departure-map';
import { integrationDay, launchDay, ozBulletin, routeBrief, t2Bulletin } from '../lib/t2-integration';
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

export function T2Integration({ day, change, departures, collected, openSearch, chooseDate }: Props) {
  const routes = departures && routeBrief(day, departures);
  const { preview, early } = change;
  return <details className="t2-change" data-testid="t2-integration">
    <summary>
      <span className="t2-heading">
        <span className="t2-date">T2 · 12월 17일 통합</span>
        <strong>아시아나 OZ → 대한항공 KE</strong>
      </span>
      <span className="t2-key">{early ? '2번 출국장 05:00 조기 개장 예정' : '일반석 체크인 카운터 변경'}</span>
      <GlanceIcon name="down" size={18}/>
    </summary>
    <div className="t2-change-body">
      <div>
        <b>일반석 카운터 · 12월 17일 출발편부터</b>
        <dl>
          <div><dt>미주·동남아·중국</dt><dd><strong>D 또는 F</strong> · 1번 출국장 쪽</dd></div>
          <div><dt>일본·유럽·대양주 등</dt><dd><strong>G~J</strong> · 2번 출국장 쪽</dd></div>
        </dl>
        <p>일등석·프레스티지석·우수회원·교통약자<br/><strong>A~D</strong> · 1번 출국장 쪽</p>
        <p>탑승구 · 공항 전광판 확인</p>
      </div>
      <div>
        {(preview || early) && <div className="t2-early">
          <b>{early ? '조기 개장일' : '2번 출국장 05:00 조기 개장 예정'}</b>
          <p>12월 17~19일, 23~26일</p>
        </div>}
        {preview ? <>
          {chooseDate && <button type="button" onClick={() => chooseDate(launchDay)}>12월 17일 출발편 보기 <GlanceIcon name="right" size={15}/></button>}
        </> : <>
          <b>T2 대한항공 · 일본·유럽행</b>
          {routes ? <>
            <p className="t2-route-count">출발 예정 {routes.count}편 · <strong>{routes.hours.map(h => hour(h)+'–'+hour(h+1)+'시').join(' · ')} {routes.hours.length > 1 ? '각 ' : ''}{routes.peak}편</strong> 최다</p>
            <p>{routes.sides.UNVERIFIED === routes.count ? '탑승구 미확인' :
              '탑승구 · 서편 '+routes.sides.WEST+'편 · 중앙 '+routes.sides.CENTER+'편 · 동편 '+routes.sides.EAST+'편 · 미확인 '+routes.sides.UNVERIFIED+'편'}</p>
            <small>출발편 기준 · {collected} KST</small>
          </> : <p>출발편 집계 미확인</p>}
          <button type="button" onClick={openSearch}>이전 OZ 편명 검색 <GlanceIcon name="right" size={15}/></button>
        </>}
      </div>
    </div>
    <div className="t2-evidence">
      <a href={t2Bulletin} target="_blank" rel="noopener noreferrer">인천공항 수속 안내 ↗</a>
      <a href={ozBulletin} target="_blank" rel="noopener noreferrer">아시아나 편명 변경표 ↗</a>
    </div>
  </details>;
}
