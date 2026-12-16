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
  const date = preview ? '12월 17일부터' : '12월 ' + day.slice(8) + '일';
  return <details className="t2-change" data-testid="t2-integration">
    <summary>
      <span><strong>{preview ? '12월 17일 대한항공·아시아나 통합 안내' : '대한항공·아시아나 통합 수속 안내'}</strong>
        <small>일반석 · 미주·동남아·중국 D·F / 일본·유럽 등 G~J</small>
        {early && <small className="t2-early">2번 출국장 05:00 조기 개장 예정</small>}
      </span>
      <GlanceIcon name="down" size={18}/>
    </summary>
    <div className="t2-change-body">
      <div>
        <b>{date} · 대한항공 일반석</b>
        <dl>
          <div><dt>1번 출국장 쪽 <strong>D·F</strong></dt><dd>미주·동남아·중국</dd></div>
          <div><dt>2번 출국장 쪽 <strong>G~J</strong></dt><dd>그 외 노선 (일본·유럽·대양주 등)</dd></div>
        </dl>
        <p>일등석과 프레스티지석, 우수회원과 교통약자는 1번 출국장 쪽 A~D에서 수속해요.</p>
        {preview || early ? <p className="t2-early">2번 출국장 05:00 개장 예정일은 12월 17~19일과 23~26일입니다.</p> : null}
        <p>탑승구는 수속 위치와 별개예요. 공항 전광판에서 확인해 주세요.</p>
      </div>
      <div>
        {preview ? <>
          <b>근무 전 확인</b>
          <p>17일 출발편부터 아시아나항공 편명이 대한항공 편명으로 변경됩니다. 17일을 선택하면 이전 OZ 편명으로 검색할 수 있어요.</p>
          {chooseDate && <button type="button" onClick={() => chooseDate(launchDay)}>12월 17일 출발편 보기 <GlanceIcon name="right" size={15}/></button>}
        </> : <>
          <b>대한항공 일본·유럽행 출발 예정</b>
          {routes ? <>
            <p className="t2-route-count">총 {routes.count}편 · <strong>{routes.hours.map(h => hour(h)+'–'+hour(h+1)+'시').join(' · ')}에 {routes.hours.length > 1 ? '각 ' : ''}{routes.peak}편</strong>으로 가장 많아요.</p>
            <p>{routes.sides.UNVERIFIED === routes.count ? '탑승구 구역은 아직 확인되지 않았어요.' :
              '탑승구 기준 · 서편 '+routes.sides.WEST+'편 · 중앙 '+routes.sides.CENTER+'편 · 동편 '+routes.sides.EAST+'편 · 미확인 '+routes.sides.UNVERIFIED+'편'}</p>
            <p>출발 시각과 매장 방문 시간은 다를 수 있어요.</p>
            <small>출발편 자료 · {collected} KST</small>
          </> : <p>선택한 날짜의 출발편 집계를 확인할 수 없어요.</p>}
          <button type="button" onClick={openSearch}>이전 OZ 편명으로 찾기 <GlanceIcon name="right" size={15}/></button>
        </>}
      </div>
    </div>
    <div className="t2-evidence">
      <a href={t2Bulletin} target="_blank" rel="noopener noreferrer">인천공항 수속 안내 ↗</a>
      <a href={ozBulletin} target="_blank" rel="noopener noreferrer">아시아나 편명 변경표 ↗</a>
    </div>
  </details>;
}
