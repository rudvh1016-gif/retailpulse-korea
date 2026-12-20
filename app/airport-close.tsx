'use client';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  change,
  closeClock,
  closeHeadline,
  count,
  flightLines,
  forecastLines,
  longDate,
  reportFor,
  scopes,
  shortDate,
  type Brief,
  type CloseArtwork,
  type Forecast,
  type CloseScope,
  type Line,
} from '../lib/airport-close';
import { shiftKstDay } from '../lib/kst';
import { reducedMotion, REVEAL_MS } from '../lib/motion';
import { animateChoice } from './use-choice-motion';

const label = (scope: CloseScope) => (scope === 'all' ? '전체' : scope);
const endpoint = '/api/live/airport-close';
async function load<T extends Brief | Forecast>(path: string, day: string, signal: AbortSignal) {
  const response = await fetch(path, { signal });
  if (!response.ok) throw Error('unavailable');
  const value: T = await response.json();
  if (value.day !== day || !Array.isArray(value.days) || value.days.length !== 3) throw Error('not-ready');
  return value;
}
function useBrief(today: string, open: boolean) {
  const [data, setData] = useState<Brief | null>(null);
  const [pax, setPax] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [paxFailed, setPaxFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const [hoursVersion, setHoursVersion] = useState(0);
  const day = shiftKstDay(today, -1);
  const reload = () => setVersion((v) => v + 1);
  const retryHours = () => setHoursVersion((v) => v + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number,
      expires = 0;
    function schedule(ms: number) {
      expires = Date.now() + ms;
      timer = window.setTimeout(() => {
        if (!document.hidden) reload();
      }, ms);
    }
    const wake = (e: Event) => {
      if (!document.hidden && expires && (Date.now() >= expires || e.type === 'online')) {
        expires = 0;
        reload();
      }
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('online', wake);
    const clock = closeClock(new Date().toISOString());
    const remaining = clock.next - Date.now() + 100;
    queueMicrotask(() => {
      if (!signal.aborted) setFailed(false);
    });
    if (clock.day !== day) {
      queueMicrotask(() => {
        if (!signal.aborted) setData(null);
      });
      schedule(60000);
    } else if (clock.waiting) {
      queueMicrotask(() => {
        if (!signal.aborted) setData({ day, days: [], waiting: true });
      });
      schedule(remaining);
    } else {
      const timeout = window.setTimeout(() => {
        controller.abort();
        setFailed(true);
        setData(null);
        schedule(Math.min(900000, remaining));
      }, 12000);
      signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
      load<Brief>(endpoint, day, signal)
        .then((result) => {
          if (signal.aborted) return;
          if (Date.now() >= clock.next || result.days.some((d, i) => d.day !== clock.keys[i]))
            throw Error('stale');
          setData(result);
          const complete = flightLines(result, 'all').complete;
          schedule(Math.min(complete ? 3600000 : 300000, Math.max(100, clock.next - Date.now() + 100)));
        })
        .catch(() => {
          if (!signal.aborted) {
            setData(null);
            setFailed(true);
            schedule(Math.min(900000, remaining));
          }
        })
        .finally(() => window.clearTimeout(timeout));
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('pageshow', wake);
      window.removeEventListener('online', wake);
    };
  }, [day, version]);
  const active = data?.day === day ? data : null;
  const needsHours = !!(open && active?.days[0]?.flights);
  useEffect(() => {
    if (!needsHours) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setPax(null);
        setPaxFailed(false);
      }
    });
    const timeout = window.setTimeout(() => {
      controller.abort();
      setPaxFailed(true);
    }, 12000);
    controller.signal.addEventListener('abort', () => window.clearTimeout(timeout), { once: true });
    load<Forecast>(endpoint + '?view=hours', day, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPax(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPax(null);
          setPaxFailed(true);
        }
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [needsHours, day, hoursVersion, version]);
  return { data: active, pax: pax?.day === day && !paxFailed ? pax : null, failed, paxFailed, reload, retryHours };
}
function Delta({
  row,
  base,
  unit = '',
  percent = false,
}: {
  row: Line;
  base: 'prior' | 'week';
  unit?: string;
  percent?: boolean;
}) {
  const { tone, verb, signed, value, pct } = change(row.now, row[base]);
  return (
    <span
      className="ac-change"
      data-tone={tone}
      aria-label={
        value === null
          ? verb
          : count(Math.abs(value)) + unit + ' ' + verb + (percent && pct ? ' ' + pct.replace(/△ |\+/g, '') : '')
      }
    >
      {signed}
      {value !== null && unit}
      {percent && pct && value !== 0 && <small> ({pct})</small>}
    </span>
  );
}
function Grid({
  rows,
  heading,
  day,
  mode,
  unit = '편',
}: {
  rows: Line[];
  heading: string;
  day: string;
  mode: 'diff' | 'base' | 'rate';
  unit?: string;
}) {
  const diff = mode !== 'base';
  const print = (v: number | null) => (v === null ? <span data-tone="missing">집계 중</span> : count(v));
  return (
    <table className="ac-table" aria-label={heading + ' 단위 ' + unit}>
      <thead>
        <tr>
          <th>{heading}</th>
          <th>{shortDate(day)}</th>
          <th>전일{diff ? '비' : ''}</th>
          <th>전주{diff ? '비' : ''}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>{print(row.now)}</td>
            {(['prior', 'week'] as const).map((base) => {
              const result = change(row.now, row[base]);
              return (
                <td key={base}>
                  {!diff ? (
                    print(row[base])
                  ) : mode === 'rate' ? (
                    result.pct ? (
                      <span
                        data-tone={result.tone}
                        aria-label={result.verb + ' ' + result.pct.replace(/△ |\+/g, '')}
                      >
                        {result.pct}
                      </span>
                    ) : (
                      <span data-tone="missing">{result.value === null ? '집계 중' : '—'}</span>
                    )
                  ) : (
                    <Delta row={row} base={base} unit={unit} />
                  )}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function Lead({ home }: { home: ReturnType<typeof flightLines> }) {
  const { title, details } = closeHeadline(home);
  if (home.result.now === null) return <>하루 출발편을 집계하고 있어요</>;
  if (!title) return <>출발편 {count(home.result.now)}편　전일 자료 확인 중</>;
  return (
    <>
      <span className="ac-headline">
        전일 대비 출발편 <span className="ac-move" data-tone={title.tone}>{title.text}</span>
      </span>
      {details.length > 0 && (
        <span className="ac-breakdown">
          {details.map((part) => (
            <span className="ac-move" key={part.label}>
              {part.label} <span data-tone={part.tone}>{part.text}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
}
// Decorative only. Keep the data, scroll position and clipboard independent of motion.
function CloseArt({ kind }: { kind: CloseArtwork }) {
  const art = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const node = art.current;
    if (!node || reducedMotion() || !window.IntersectionObserver) return;
    // Observe the stationary divider, never the moving artwork inside it.
    const divider = node.closest<HTMLElement>('.ac-report .ac-scene');
    if (divider) divider.dataset.reveal = 'waiting';
    let stop: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.35 || stop) return;
      observer.disconnect();
      if (divider) {
        divider.dataset.reveal = 'shown';
        return;
      }
      const start = kind === 'routes' ? 'translate(-14px, 7px)' : 'translateY(7px)';
      stop = animateChoice(node, [{ opacity: 0.35, transform: start }, { opacity: 1, transform: 'none' }], REVEAL_MS);
    }, { root: node.closest('.ac-content'), threshold: 0.35 });
    observer.observe(divider ?? node);
    return () => {
      observer.disconnect();
      if (divider) delete divider.dataset.reveal;
      stop?.();
    };
  }, [kind]);
  return (
    <span className="ac-scene" aria-hidden="true">
      <span className="ac-art" data-art={kind} ref={art}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" focusable="false">
          {kind === 'routes' && <path d="M3 21h18M3 12l3 1 5-2.7L6.8 5l2.3-1 6.5 4 3.5-1.8c2.8-1.4 4.1 1.9 1.5 3.4L6.1 17 2 13z" />}
          {kind === 'gates' && <>
            <rect x="2.5" y="3" width="19" height="9" rx="2" />
            <path d="M6.5 12v9m11-9v9M10 21v-5h4v5M8 7.5h8m-2-2 2 2-2 2" />
          </>}
          {kind === 'passengers' && <>
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M16 5a3.3 3.3 0 0 1 0 6.3m1.8 3A5 5 0 0 1 21.5 19v1" />
          </>}
        </svg>
      </span>
    </span>
  );
}

function ForecastBlock({
  forecast,
  scope,
  mode,
  failed,
  retry,
}: {
  forecast: Forecast | null;
  scope: CloseScope;
  mode: 'diff' | 'base' | 'rate';
  failed: boolean;
  retry: () => void;
}) {
  const rows = forecast ? forecastLines(forecast, scope) : [];
  const missing = rows.some((x) => [x.now, x.prior, x.week].includes(null));
  return (
    <section>
      <h3 className="ac-topic">
        <span>출국 예상 여객 <small>환승 제외</small></span>
        <CloseArt kind="passengers" />
      </h3>
      {forecast ? (
        <>
          <Grid rows={rows} heading="시간대" day={forecast.day} mode={mode} unit="명" />
          {scope === 'all' && (
            <Grid
              rows={(['T1', 'T2'] as const).map((key) => ({ ...forecastLines(forecast, key)[0], label: key }))}
              heading="터미널"
              day={forecast.day}
              mode={mode}
              unit="명"
            />
          )}
        </>
      ) : (
        !failed && <p className="ac-tip">예상 여객을 불러오고 있어요</p>
      )}
      {(failed || missing) && (
        <div className="ac-tip">
          하루치가 확인되지 않은 여객 수는 제외했어요. <button onClick={retry}>다시 확인</button>
        </div>
      )}
    </section>
  );
}
const readKey = (scope: CloseScope) => 'kt:close:read:' + scope;
function wasRead(scope: CloseScope, day: string) {
  try {
    return localStorage.getItem(readKey(scope)) === day;
  } catch {
    return false;
  }
}

function subscribeRead(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener('kt-close-read', notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener('kt-close-read', notify);
  };
}
export function AirportClose({ scope, today }: { scope: CloseScope; today: string }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<CloseScope>(scope);
  const [mode, setMode] = useState<'diff' | 'base' | 'rate'>('diff');
  const [page, setPage] = useState<'summary' | 'report'>('summary');

  const [copyStatus, setCopyStatus] = useState<{ text: string; result: 'ok' | 'manual' } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const { data, pax, failed, paxFailed, reload, retryHours } = useBrief(today, open);
  const day = shiftKstDay(today, -1);
  const ready = data && !data.waiting && data.days.length === 3 ? data : null;
  const home = ready ? flightLines(ready, scope) : null;
  const selection = open && ready ? (tab === scope ? home : flightLines(ready, tab)) : null;
  const complete = !!selection?.complete;
  const report = open && page === 'report' && ready ? reportFor(ready, tab, pax) : [];
  const reportText = report.map((line) => line.map((piece) => piece.text).join('')).join('\n\n');
  const showingReport = page === 'report' && !!report.length;
  const paxTotal = pax ? forecastLines(pax, tab)[0] : null;
  const paxReady = !!paxTotal && ![paxTotal.now, paxTotal.prior, paxTotal.week].includes(null);
  const homeComplete = home?.complete;
  const awaitingHours = complete && !pax && !paxFailed;
  const read = useSyncExternalStore(
    subscribeRead,
    () => wasRead(scope, day),
    () => false,
  );
  const copied = copyStatus?.text === reportText ? copyStatus.result : null;
  useEffect(() => {
    if (!open || !complete) return;
    try {
      localStorage.setItem(readKey(tab), day);
    } catch {
      /* Storage may be disabled. */
    }
    window.dispatchEvent(new Event('kt-close-read'));
  }, [open, complete, tab, scope, day]);
  useEffect(() => {
    const element = dialog.current;
    if (!element || !open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, [open]);
  useEffect(() => {
    if (open) {
      panel.current?.scrollTo(0, 0);
      title.current?.focus({ preventScroll: true });
    }
  }, [open, tab, page, day]);

  useEffect(() => {
    if (copied === 'manual') {
      copyField.current?.focus();
      copyField.current?.select();
    }
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopyStatus({ text: reportText, result: 'ok' });
    } catch {
      setCopyStatus({ text: reportText, result: 'manual' });
    }
  }
  function back() {
    if (showingReport) setPage('summary');
    else setOpen(false);
  }
  const noticeTitle = failed
    ? '마감 자료를 불러오지 못했어요'
    : data?.waiting
      ? '오전 3시에 요약본이 열립니다'
      : !ready
        ? '마감 자료를 확인하고 있어요'
        : null;
  const summaryLabel = homeComplete ? '요약본 확인하기' : '집계 현황 보기';
  const notice = (
    <>
      <span className="ac-first">
        <span>
          어제 공항은 <b>{label(scope)}</b>
          {homeComplete && !read && <em>NEW</em>}
        </span>
        <span className="ac-action">{failed ? '다시 시도' : ready ? summaryLabel + ' 〉' : ''}</span>
      </span>
      <span className="ac-summary" key={scope}>
        {noticeTitle ?? (home && <Lead home={home} />)}
      </span>
      <span className="ac-meta">
        <span>{longDate(day)}</span>
        {home?.result.now != null && home.result.prior != null && <span>총 {count(home.result.now)}편</span>}
        {scope === 'T1' && home && <span>탑승구는 본관 기준</span>}
        {ready && (!homeComplete || scope !== 'T1') && (
          <span>{homeComplete ? '03시부터 조회' : '일부 집계 중'}</span>
        )}
      </span>
    </>
  );
  return (
    <>
      <button
        type="button"
        className="ac-notice"
        aria-haspopup={ready ? 'dialog' : undefined}
        disabled={!ready && !failed}
        onClick={() => {
          if (failed) {
            reload();
            return;
          }
          setCopyStatus(null);
          setTab(scope);
          setMode('diff');
          setPage('summary');
          setOpen(true);
        }}
      >
        {notice}
      </button>
      <dialog
        className="ac-dialog"
        ref={dialog}
        aria-labelledby="ac-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            back();
          }
        }}
        onCancel={(e) => {
          e.preventDefault();
          if (e.cancelable) back();
          else setOpen(false);
        }}
        onClick={(e) => {
          if (e.target === dialog.current) setOpen(false);
        }}
      >
        {open && (
          <div className="ac-body" data-view={page}>
            <div className="ac-top">
              <button aria-label={showingReport ? '요약본으로 돌아가기' : '한눈에로 돌아가기'} onClick={back}>
                〈 {showingReport ? '요약본' : '한눈에'}
              </button>
              <h2 ref={title} tabIndex={-1} id="ac-title" data-heading="subsection"><span className="heading-marker" aria-hidden="true" />
                {showingReport ? '보고용 문구' : '어제 공항은'}
              </h2>
              <button aria-label="닫기" onClick={() => setOpen(false)}>
                닫기
              </button>
            </div>
            <div
              className="ac-tabs"
              role="group"
              aria-label="요약 터미널"
              style={{ '--index': scopes.indexOf(tab) } as CSSProperties}
            >
              {scopes.map((key) => (
                <button
                  key={key}
                  data-tab={key}
                  aria-pressed={tab === key}
                  onClick={() => {
                    setCopyStatus(null);
                    setTab(key);
                  }}
                >
                  {label(key)}
                </button>
              ))}
            </div>
            <div
              className="ac-content"
              ref={panel}
              tabIndex={0}
              aria-label={showingReport ? '보고 내용' : '마감 내역'}
              role="region"
            >
              <div key={day + tab + page} className="ac-in">
                <div className="ac-date">
                  <strong>{longDate(day)}</strong>
                  <span>{ready ? (complete ? '하루 마감' : '잠정 집계') : '확인 중'}</span>
                </div>
                <p className="ac-sub">
                  00–24시 기준　전일 {shortDate(shiftKstDay(day, -1))}　전주 동요일{' '}
                  {shortDate(shiftKstDay(day, -7))}
                </p>
                {ready && selection ? (
                  <>
                    {showingReport ? (
                      <div className="ac-report">
                        {report.map((line, i) => (
                          <p key={i}>
                            {line.map(({ text, tone, art }, j) => {
                              if (art) {
                                const lead = text.replace(/, $/, '').trimEnd();
                                const split = lead.indexOf('(');
                                const label = split < 0 ? lead : lead.slice(0, split);
                                const value = label.lastIndexOf(' ') + 1;
                                return (
                                  <span key={j} className="ac-lead">
                                    <CloseArt kind={art} />
                                    {art === 'gates' ? <span>{label}</span> : <>
                                      <span>{label.slice(0, value)}</span>
                                      <strong>{label.slice(value)}</strong>
                                      {split >= 0 && <small>{lead.slice(split)}</small>}
                                    </>}
                                  </span>
                                );
                              }
                              const end = tone ? text.indexOf(')') + 1 : 0;
                              return (
                                <span key={j} data-tone={tone}>
                                  {end > 0 && <span className="ac-move">{text.slice(0, end)}</span>}
                                  {text.slice(end)}
                                </span>
                              );
                            })}
                          </p>
                        ))}
                        {copied === 'manual' && (
                          <>
                            <label htmlFor="ac-copy">선택된 문장을 길게 눌러 복사해 주세요</label>
                            <textarea readOnly id="ac-copy" ref={copyField} value={reportText} />
                          </>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="ac-hero">
                          <div className="ac-hlabel">
                            <strong>출발편</strong>
                            <span>{tab === 'T2' ? 'T2' : tab === 'T1' ? 'T1 본관과 탑승동' : 'T1과 T2 합산'}</span>
                          </div>
                          <div className="ac-total">
                            {selection.result.now !== null ? (
                              <>
                                {count(selection.result.now)}
                                <small>편</small>
                              </>
                            ) : (
                              '집계 중'
                            )}
                          </div>
                          <div className="ac-compare">
                            <div>
                              전일 대비 <Delta row={selection.result} base="prior" percent unit="편" />
                            </div>
                            <div>
                              전주 대비 <Delta row={selection.result} base="week" percent unit="편" />
                            </div>
                          </div>
                        </div>
                        {!complete && (
                          <div className="ac-tip">
                            확인된 항목만 표시합니다. 집계가 끝나면 보고 문구가 열립니다.{' '}
                            <button onClick={reload}>다시 확인</button>
                          </div>
                        )}
                        <div className="ac-switch" role="group" aria-label="비교표 표시 방식">
                          {(['diff', 'rate', 'base'] as const).map((m, i) => (
                            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
                              {['증감 수', '증감률', '날짜별 수치'][i]}
                            </button>
                          ))}
                        </div>
                        {mode === 'rate' && (
                          <p className="ac-tip">비교 기준이 5편 미만이면 증감률을 표시하지 않습니다.</p>
                        )}
                        {tab === 'all' && (
                          <section>
                            <h3>터미널별 출발편</h3>
                            <Grid rows={selection.totals} heading="터미널" day={day} mode={mode} />
                          </section>
                        )}
                        <section>
                          <h3 className="ac-topic">
                            <span>주요 목적지 <small>출발편</small></span>
                            <CloseArt kind="routes" />
                          </h3>
                          {selection.routes.length ? (
                            <Grid rows={selection.routes} heading="국가" day={day} mode={mode} />
                          ) : (
                            <p className="ac-tip">목적지 분류를 확인하고 있어요</p>
                          )}
                        </section>
                        <section>
                          <h3 className="ac-topic">
                            <span>탑승구 배정 <small>출발편</small></span>
                            <CloseArt kind="gates" />
                          </h3>
                          {selection.areas.map(({ key, rows }) => (
                            <Grid
                              key={key}
                              rows={rows}
                              heading={key === 'T1' ? 'T1 본관' : 'T2'}
                              day={day}
                              mode={mode}
                            />
                          ))}
                          <p className="ac-tip">중앙은 양쪽에 포함돼 두 수치를 합산하지 않습니다.</p>
                        </section>
                        {selection.result.now !== null && (
                          <ForecastBlock
                            forecast={pax}
                            scope={tab}
                            mode={mode}
                            failed={paxFailed}
                            retry={retryHours}
                          />
                        )}
                        <p className="ac-fine">
                          한국시간 출발 예정시각 기준입니다. 결항은 제외하고 공동운항은 한 편으로 집계합니다.
                          여객은 환승을 제외한 예측치입니다.
                        </p>
                      </>
                    )}
                  </>
                ) : (
                  <div className="ac-tip">
                    {noticeTitle} {failed && <button onClick={reload}>다시 확인</button>}
                  </div>
                )}
              </div>
            </div>
            <div className="ac-bottom">
              {showingReport && !paxReady && !awaitingHours && (
                <div className="ac-tip">여객 집계 확인 전에는 출발편과 탑승구만 포함됩니다.</div>
              )}
              <button
                disabled={!complete || (showingReport && awaitingHours)}
                className="ac-primary"
                onClick={() => (showingReport ? copy() : setPage('report'))}
                aria-live="polite"
              >
                {!complete
                  ? '마감 자료 확인 중'
                  : showingReport && awaitingHours
                    ? '예상 여객 확인 중'
                    : showingReport
                      ? copied === 'ok'
                        ? '보고 문구 복사 완료'
                        : copied === 'manual'
                          ? '다시 복사'
                          : '보고 문구 복사'
                      : '보고 문구 보기'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
