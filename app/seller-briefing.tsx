'use client';
import { useEffect, useState } from 'react';
import { kstDayOf, shiftKstDay } from '../lib/kst';
import { AIRPORT_SIDES_VERSION } from '../lib/airport-sides';
import type { ShiftBriefingInput } from '../lib/shift-briefing';
import type { IndustryId } from '../lib/industry-ids';
import type { LiveSummary } from './live-signals';
import {
  compareBands,
  hourBands,
  interval,
  clock,
  minuteAt,
  peakOf,
  counts,
  region,
  shiftFacts,
  zones,
  hourlyForecast,
  type Zone,
} from '../lib/seller-shift';
import {
  pending,
  empty,
  getLocal,
  setLocal,
  firstKey,
  parse,
  readBook,
  saveBook,
  recent,
  repeated,
  type Book,
} from '../lib/seller-device';
import { kstMinute } from '../lib/shift-handoff';
import { Planner, Tasks, Recall } from './seller-work';
import { SellerTalk } from './seller-talk';
import './seller.css';
import { ShiftAlerts } from './shift-alert-settings';

export type SellerInput = ShiftBriefingInput & {
  countryDays?: import('../lib/holiday-period-comparison.mjs').DailyObservation[];
  summary?: LiveSummary | null;
  onDate?: (day: string) => void;
  privateMode?: boolean;
};
type Last = { day: string; at: string; counts: Record<string, number>; scope: string };
const previousKey = 'koretail-shift-deltas-v1';
function useDifference(day: string, scope: string, at: string, values: string) {
  const [last, setLast] = useState<Last | null>(null);
  useEffect(() => {
    if (!at || !values || !scope) return;
    const rows = parse<Last[]>(
      previousKey,
      [],
      (x) =>
        Array.isArray(x) &&
        x.every((r) => r && r.counts && typeof r.counts === 'object' && typeof r.at === 'string'),
    );
    const previous = rows.find((x) => x.day === day && x.scope === scope);
    if (previous && Date.parse(previous.at) >= Date.parse(at)) return;
    const frame = requestAnimationFrame(() => setLast(previous ?? null));
    setLocal(
      previousKey,
      JSON.stringify(
        [{ day, scope, at, counts: JSON.parse(values) }, ...rows.filter((r) => r !== previous)].slice(0, 6),
      ),
    );
    return () => cancelAnimationFrame(frame);
  }, [day, scope, at, values]);
  if (!values || last?.scope !== scope || last.day !== day || !(Date.parse(last.at) < Date.parse(at))) return null;
  const next: Last['counts'] = JSON.parse(values);
  const changes = Array.from(new Set([...Object.keys(last.counts), ...Object.keys(next)]))
    .map((code) => ({ code, a: last.counts[code] ?? 0, b: next[code] ?? 0 }))
    .filter((x) => x.a !== x.b && Number.isSafeInteger(x.a))
    .sort((x, y) => Math.abs(y.b - y.a) - Math.abs(x.b - x.a));
  return changes.length ? { ...changes[0], at: last.at } : null;
}
function Direction({
  all,
  now,
  start,
  end,
  zone,
  terminal,
}: {
  all: NonNullable<ReturnType<typeof shiftFacts>['all']>;
  now: number;
  start: number;
  end: number;
  zone: Zone;
  terminal: string;
}) {
  const [choice, choose] = useState<Zone | null>(null);
  const selected = choice ?? zone;
  const diff = compareBands(hourBands(all, start, end), selected, now);
  const title = (key: keyof typeof zones) => (key === 'ALL' ? terminal + ' 전체' : zones[key]);
  const first = diff?.rows.find((row) => row.key === selected);
  const [total] = diff?.rows ?? [];
  return (
    <div data-testid="seller-direction">
      {diff && first && (
        <>
          <h3>
            {clock(diff.right.start)}부터 {title(selected)} 출발편
            {first.delta
              ? '이 ' + Math.abs(first.delta) + '편 ' + (first.delta > 0 ? '늘어요' : '줄어요')
              : '은 ' + first.b + '편 그대로예요'}
          </h3>
          <p>
            {interval(diff.left)} → {interval(diff.right)} · {title('ALL')} {total.a}편 → {total.b}편
            {selected !== 'ALL' && ' / ' + title(selected) + ' ' + first.a + '편 → ' + first.b + '편'}
          </p>
        </>
      )}
      <details>
        <summary>구역별 비교</summary>
        <label>
          이번에만 볼 구역
          <select value={selected} onChange={(e) => choose(e.target.value as Zone)}>
            {(Object.keys(zones) as Zone[]).slice(0, 6).map((key) => (
              <option key={key} value={key}>
                {title(key)}
              </option>
            ))}
          </select>
        </label>
        {diff ? (
          <>
            <p>
              같은 수집본 · {interval(diff.left)} → {interval(diff.right)}
            </p>
            {diff.rows
              .filter((r) => r.key !== 'CONCOURSE' || terminal === 'T1')
              .sort((a, b) => Number(b.key === selected) - Number(a.key === selected))
              .map(({ key, a, b, delta, rate }) => (
                <div key={key} className="seller-diff">
                  <span>{title(key)}</span>
                  <b>
                    {a}편 → {b}편
                  </b>
                  <span data-dir={Math.sign(delta)}>
                    {delta ? Math.abs(delta) + '편 ' + (delta > 0 ? '증가' : '감소') : '변화 없음'}{' '}
                    {rate !== null && (rate > 0 ? '+' : rate < 0 ? '△' : '') + Math.abs(rate) + '%'}
                  </span>
                </div>
              ))}
            <p>중앙 포함 행은 참고용이에요. 다른 줄과 더하지 마세요.</p>
          </>
        ) : (
          <p>비교 가능한 다음 구간이 없거나 변화가 없어요.</p>
        )}
      </details>
    </div>
  );
}
export function useSeller(input: SellerInput | undefined, industry: IndustryId | null, saved: boolean) {
  const { day = '', terminal = 'T1', hours, side, nowIso, summary } = input ?? {};
  const today = nowIso && Number.isFinite(Date.parse(nowIso)) ? kstDayOf(nowIso) : '';
  const base = [terminal, side ?? 'ALL', hours?.open, hours?.close, industry].join('/');
  const local = !!input && !input.privateMode;
  const [zoneChoice, setZone] = useState<{ base: string; zone: Zone } | null>(null);
  const initial = side ? ((side + '+') as Zone) : 'ALL';
  const zone =
    zoneChoice?.base === base
      ? zoneChoice.zone
      : local && side && getLocal('koretail-zone:' + base) === side
        ? side
        : initial;
  const scope = base + '/' + zone;
  const [draft, setDraft] = useState<{ scope: string; book: Book } | null>(null);
  const [failed, fail] = useState(false);
  const [first, setFirst] = useState(() => getLocal(firstKey) === '1');
  const [temp, setTemp] = useState(false);
  const memory = temp || !local;
  const book = draft?.scope === scope ? draft.book : memory || !today ? empty() : readBook(scope, today);
  const facts = input && today ? shiftFacts(input, zone) : null;
  const rows = facts?.area;
  const at = input?.flights?.serviceDateKst === day ? (input.flights.retrievedAt ?? '') : '';
  const diff = useDifference(
    day,
    scope + AIRPORT_SIDES_VERSION,
    at,
    !memory && rows && rows.every((x) => x.country) ? JSON.stringify(counts(rows)) : '',
  );
  const via = typeof location === 'undefined' ? '' : new URLSearchParams(location.search).get('via');
  const explanation =
    via === 'team'
      ? '전달받은 메시지의 날짜와 현재 자료는 다를 수 있어요. 이 브라우저의 근무 조건을 사용해요.'
      : via === 'push'
        ? day + ' 근무 알림 · 아래 수집 시각과 최신 내용을 확인하세요.'
        : '';
  const enabled = Boolean(input);
  useEffect(() => {
    if (!enabled || !day) return;
    if (['#shift-records', '#shift-alerts', '#shift-report'].includes(location.hash))
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
  }, [day, enabled]);
  if (!input || !today || !facts?.win || facts.win.crossesMidnight) return null;
  const start = facts.win.startMin,
    end = facts.win.endMin,
    now = minuteAt(day, nowIso!);
  const closing = now >= end - 30 && day === today && book.off !== day,
    off = book.off === day,
    valid = day >= today && !off;
  const tomorrow = shiftKstDay(today, 1);
  function update(next: Book) {
    const state = { ...next, entries: recent(next.entries, today) };
    setDraft({ scope, book: state });
    if (!memory) fail(!saveBook(scope, state));
  }
  const prior = book.entries.filter((r) => r.day < day && r.span);
  const pattern = book.consent ? repeated(prior) : null;
  const peaks = rows ? peakOf(hourBands(rows, start, end)) : [];
  const stamp = at && Date.parse(at) <= Date.parse(nowIso!) ? kstMinute(at) : '';
  const forecasts = hourlyForecast(day, terminal, summary, nowIso!);
  const shared = { book, day, update },
    times = { start, end, now };
  const slot = getLocal('koretail-shift-slot:' + hours?.open + '-' + hours?.close);
  const todo = pending(book, day);
  return {
    zone,
    book,
    todo,
    scope,
    closing,
    closingData: { ...input, zone, area: rows ?? null, all: facts.all, today },
    top: (
      <div className="seller" data-testid="seller-brief">
        {explanation && <p>{explanation}</p>}
        {via === 'push' && <AlertReason key={day} day={day} />}
        {day !== today && (
          <button type="button" onClick={() => input.onDate?.(today)}>
            오늘로 돌아가기
          </button>
        )}
        {day === tomorrow && (
          <h3>
            내일 {day} · {terminal} {zones[zone]}
          </h3>
        )}
        {slot && ['오픈', '미들', '마감'].includes(slot) && (
          <p>
            {slot}조 · {clock(start)}–{clock(end)}
          </p>
        )}
        {side && (
          <label>
            <input
              type="checkbox"
              checked={zone === side}
              onChange={(e) => {
                const next = e.target.checked ? side : initial;
                setZone({ base, zone: next });
                if (!memory && !setLocal('koretail-zone:' + base, next)) fail(true);
              }}
            />
            {zones[side]}만 보기 {zone !== side ? '· 현재 중앙 포함' : ''}
          </label>
        )}
        {off ? (
          <p>휴무로 표시했어요.</p>
        ) : (
          side && (
            <div className="seller-area">
              {rows ? (
                <>
                  <h3>{zones[zone]} 출발 예정</h3>
                  <strong>{rows.length}편</strong>
                  {peaks.length > 0 && (
                    <p>
                      출발편 최다 · {peaks.map(interval).join(', ')} · {peaks[0].rows.length}편
                    </p>
                  )}
                  <details>
                    <summary>내 구역 시간대별 출발편</summary>
                    {hourBands(rows, start, end).map((b) => (
                      <div className="seller-line" key={b.start}>
                        {interval(b)} <strong>{b.rows.length}편</strong>
                      </div>
                    ))}
                  </details>
                </>
              ) : (
                <p>
                  {day === tomorrow ? '내일 ' : ''}
                  {zones[zone]} 출발편은 아직 확인 중이에요.
                </p>
              )}
            </div>
          )
        )}
        {valid && facts.all && now < end && (
          <Direction key={day + scope} all={facts.all} zone={zone} terminal={terminal} {...times} />
        )}
        {valid && diff && (
          <p>
            {zones[zone]} · {region(diff.code)}행 {diff.a}편 → {diff.b}편 · {kstMinute(diff.at)}과 {stamp} 수집본
            비교
          </p>
        )}
        {valid && prior[0] && (
          <p>
            지난 근무({prior[0].day})에는 {interval(prior[0].span!)}에 응대가 가장 많이 겹쳤어요.
          </p>
        )}
        {valid && pattern && (
          <p>
            최근 같은 조건 {pattern.total}회 중 {pattern.hits}회가 {interval(pattern.span)}였어요.
          </p>
        )}
        {valid && <Tasks {...shared} key={'tasks:' + scope + day} closing={closing} />}
        {side && (
          <p>
            같은 시간 {terminal} 전체{terminal === 'T1' ? '(탑승동 포함)' : ''} ·{' '}
            {facts.all ? facts.all.length + '편' : '확인 중'} · 인천국제공항공사{' '}
            {stamp ? stamp + ' KST' : '수집 시각 미확인'}
          </p>
        )}
        {closing && (
          <button
            type="button"
            className="shift-primary"
            onClick={() =>
              document.querySelector<HTMLButtonElement>('.shift-briefing .writer-modes button')?.focus()
            }
          >
            다음 조에 전달
          </button>
        )}
        {valid && now < end && (
          <Planner
            key={'plan:' + scope + day}
            {...shared}
            {...times}
            rows={rows ?? null}
            source={stamp || '미확인'}
            forecasts={forecasts}
            forecastTime={
              forecasts.size
                ? kstMinute(summary?.airport.passengerForecastRetrievedAtByTerminal?.[terminal])
                : '미확인'
            }
          />
        )}
        {day >= today && (
          <button type="button" onClick={() => update({ ...book, off: off ? undefined : day, plan: undefined })}>
            {off ? '휴무 해제' : '휴무'}
          </button>
        )}
        {local && (
          <details open={saved || undefined}>
            <summary>내 근무 설정</summary>
            {!memory && (
              <p>
                <a
                  href="#shift-records"
                  onClick={() => document.getElementById('shift-records')?.setAttribute('open', '')}
                >
                  이 기기의 근무 기록
                </a>
                {' · '}
                <a
                  href="#shift-alerts"
                  onClick={() => document.querySelector('#shift-alerts details')?.setAttribute('open', '')}
                >
                  근무 알림
                </a>
                <br />
                업무와 응대 기록은 이 브라우저에만 남아요. 같은 조건의 최근 90일, 최대 60건까지 보관해요.
              </p>
            )}
            <label>
              <input
                type="checkbox"
                checked={first}
                onChange={(e) => {
                  setFirst(e.target.checked);
                  if (!setLocal(firstKey, e.target.checked ? '1' : null)) fail(true);
                }}
              />
              다음부터 내 근무 먼저 보기
            </label>
            <label>
              <input
                type="checkbox"
                checked={temp}
                onChange={(e) => {
                  setTemp(e.target.checked);
                  setDraft(null);
                }}
              />
              이번만 보기 · 업무와 기록을 저장하지 않음
            </label>
          </details>
        )}
        {!memory && (
          <ShiftAlerts
            key={scope + ':alerts:' + day}
            {...{ today, terminal, zone, start, end, scope }}
            tasks={todo.length > 0}
            off={book.off}
            suggest={valid && !!rows && (saved || !!diff)}
          />
        )}
        {failed && <p role="status">저장하지 못했어요. 이번 화면에서만 유지돼요.</p>}
      </div>
    ),
    beforeShare: <Recall {...shared} {...times} temporary={memory} now={off ? -1 : now} key={scope + day} />,
    talk: <SellerTalk industry={industry} />,
  };
}

function AlertReason({ day }: { day: string }) {
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const names: Record<string, string> = {
      task: '직접 설정한 준비사항',
      peak: '출발편 집중 시간 이동',
      increase: '최근 같은 요일 대비 목적지 증가',
      mix: '목적지 비중 변화',
      holiday: '관심 국가의 연휴 시작',
    };
    function receive({ data }: MessageEvent) {
      if (data?.type !== 'shift-alert' || data.day !== day || !Array.isArray(data.events)) return;
      const list = data.events.filter((x: string) => Object.hasOwn(names, x)).map((x: string) => names[x]);
      if (Number.isFinite(data.at)) list.push('운항 자료 ' + kstMinute(new Date(data.at).toISOString()) + ' KST');
      if (data.events.includes('holiday') && typeof data.source === 'string' && data.source.startsWith('https://'))
        list.push(day + ' · ' + data.source);
      setReason(list.join(' · '));
    }
    navigator.serviceWorker.addEventListener('message', receive);
    navigator.serviceWorker
      .getRegistration('/shift-notifications/')
      .then((r) => r?.active?.postMessage({ type: 'shift-reason', day }))
      .catch(() => {});
    return () => navigator.serviceWorker.removeEventListener('message', receive);
  }, [day]);
  return <p role="status">{reason}</p>;
}
