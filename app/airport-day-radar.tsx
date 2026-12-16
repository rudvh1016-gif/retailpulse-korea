'use client';
import {similarDestinationNote} from '../lib/airport-day-copy';

/**
 * "What is different today" and "days like today" for the business screen's
 * airport block. Loaded when the block scrolls into view (app/airport-sides.tsx).
 *
 * Reads: the date's flights through the shared loader (the departure map uses
 * the same request) and /api/live/airport-days (at most 63 stored daily
 * profiles). Everything else is computed here. The only thing kept is this
 * device's last look at the same date and terminal, for "changed since".
 */
import { useEffect, useId, useMemo, useState } from 'react';
import type { Lang } from './retailpulse-data';
import { useFlights } from './flights-client';
import { useAirportHistory } from './airport-history-client';
import { dailyFlightProfile, type ProfileRow } from '../lib/airport-day-profile';
import { lastSeenOf, radar, similarDays, terminalDay, type LastSeen, type TerminalDay, type ViewTerminal } from '../lib/airport-day-compare';
import { dayCopy as copy, dayEastShare, dayHourSpan, dayLabel, shortDayLabel, radarLine, similarLines, similarHighlights, topGroups } from '../lib/airport-day-copy';
import {ComparisonCards} from './comparison-cards';
import { CountChange, RateText } from './change-rate';
import './airport-day-radar.css';

const LAST_SEEN_KEY = 'koretail-airport-radar-v1';
const LAST_SEEN_LIMIT = 12;

function readLastSeen(date: string, terminal: ViewTerminal): LastSeen | null {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_SEEN_KEY) ?? '[]') as LastSeen[];
    return Array.isArray(all) ? all.find((entry) => entry.date === date && entry.terminal === terminal) ?? null : null;
  } catch { return null; }
}

function writeLastSeen(entry: LastSeen) {
  try {
    const all = (JSON.parse(localStorage.getItem(LAST_SEEN_KEY) ?? '[]') as LastSeen[]).filter((other) => !(other.date === entry.date && other.terminal === entry.terminal));
    localStorage.setItem(LAST_SEEN_KEY, JSON.stringify([entry, ...all].slice(0, LAST_SEEN_LIMIT)));
  } catch { /* a blocked storage only loses the "since last" line */ }
}

type History = { status: 'OK'; days: TerminalDay[]; stored: number } | { status: 'FAILED' };

function useHistory(date: string, terminal: ViewTerminal): History | undefined {
  const history = useAirportHistory(date);
  return history?.status === 'OK'
    ? { status: 'OK', days: history.payload.history.map(day => day[terminal]), stored: history.payload.history.length }
    : history;
}

function kstClock(iso: string): string {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(11, 16) : '';
}

function HourBars({ lang, current, other }: { lang: Lang; current: TerminalDay; other: TerminalDay }) {
  const id = useId().replace(/:/g, '');
  const max = Math.max(1, ...current.hours, ...other.hours);
  const width = 480, height = 90, bar = width / 24;
  return <svg viewBox={`0 0 ${width} ${height + 16}`} width="100%" role="img" data-testid="similar-hours"
    aria-label={`${copy.today[lang]} / ${copy.thatDay[lang]}`} style={{ display: 'block', maxWidth: 520 }}>
    <defs>{[['current','#c4e6f3','#f3fbfe'],['other','#bedbd2','#f3faf7']].map(([name,bottom,top])=><linearGradient key={name} id={`${id}-${name}`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor={bottom}/><stop offset="1" stopColor={top}/></linearGradient>)}</defs>
    {[[current,'current'],[other,'other']].map(([day,name])=>(day as TerminalDay).hours.map((value,hour)=>{
      const x=hour*bar+(name==='current'?1:bar/2), y=height-value/max*height, w=bar/2-1, h=value/max*height, cap=Math.min(3,h);
      return <g className="chart-fill-y-svg" key={`${name}-${hour}-${value}-${max}`}><title>{name==='current'?copy.today[lang]:copy.thatDay[lang]} {String(hour).padStart(2,'0')}: {value}</title><rect x={x} y={y} width={w} height={h} fill={`url(#${id}-${name})`}/>{value>0&&<><path d={`M${x+w-2} ${y}h2v${h}h-2Z`} fill={name==='current'?'#9fc7d8':'#9dbdb1'}/><path d={`M${x} ${y}h${w}l-2 ${cap}h${2-w}Z`} fill="#fff" opacity=".85"/></>}</g>;
    }))}
    <line x1="0" x2={width} y1={height} y2={height} stroke="var(--line)"/>
    {[0, 6, 12, 18, 23].map((hour) => <text key={hour} x={hour * bar + 2} y={height + 13} fontSize={11} fill="var(--muted)">{String(hour).padStart(2, '0')}</text>)}
  </svg>;
}

export default function DayRadarBlock({ lang, date, dayRelation, terminal, nowIso, holidays, isHoliday }: {
  lang: Lang; date: string; dayRelation: 'PAST' | 'TODAY' | 'FUTURE'; terminal: ViewTerminal; nowIso: string;
  holidays: ReadonlyArray<{ country: string; name: string }>;
  /** CN/JP official holiday status of any date, or null when the calendar does not cover it. */
  isHoliday: (day: string) => boolean | null;
}) {
  const flights = useFlights(date);
  const history = useHistory(date, terminal);
  const [open, setOpen] = useState<string | null>(null);
  const current = useMemo(() => {
    if (flights?.status !== 'OK' || flights.payload.truncated) return null;
    const rows = flights.payload.flights.filter((flight) => flight.direction === undefined || flight.direction === 'departure') as ProfileRow[];
    if (!rows.length) return null;
    return terminalDay(dailyFlightProfile(rows, date, dayRelation === 'PAST'), terminal);
  }, [flights, date, dayRelation, terminal]);
  const [lastSeen] = useState(() => (typeof window === 'undefined' ? null : readLastSeen(date, terminal)));
  useEffect(() => {
    if (current && dayRelation === 'TODAY') writeLastSeen(lastSeenOf(current, terminal, nowIso));
    // Remember only the values; re-render with the same values writes the same entry.
  }, [current, dayRelation, terminal, nowIso]);

  if (flights === undefined || history === undefined) return <p className="prep-note" data-testid="radar-loading">{copy.loading[lang]}</p>;
  if (history.status === 'FAILED' || flights.status === 'FAILED') return <p className="prep-note" data-testid="radar-failed">{copy.failed[lang]}</p>;
  if (flights.payload.truncated) return <p className="prep-note" data-testid="radar-incomplete">{copy.incomplete[lang]}</p>;
  if (!current) return <p className="prep-note" data-testid="radar-no-current">{copy.noCurrent[lang]}</p>;

  const complete = history.days.filter((day) => day.complete);
  const { items, weekdayDays } = radar({ current, history: history.days, lastSeen: lastSeen && lastSeen.checkedAt < nowIso ? lastSeen : null, terminal, holidays });
  const similar = similarDays({ current, history: history.days, isHoliday });
  const eligible = history.days.filter((day) => day.complete && day.day < current.day && day.total > 0 && day.hours.some((value) => value > 0))
    .sort((a, b) => a.day.localeCompare(b.day));
  const comparable = items.some((item) => item.kind.startsWith('WEEKDAY'));

  return <div data-testid="day-radar">
    <h3 data-heading="subsection"><span className="heading-marker" aria-hidden="true"/>{copy.radarTitle[lang]}</h3>
    <ol className="prep-facts" data-testid="radar-items">
      {items.map((item, index) => <li key={index} data-kind={item.kind}><strong>{radarLine(item, terminal, lang, kstClock, current.day)}</strong></li>)}
    </ol>
    {!weekdayDays.length && <p className="prep-note" data-testid="radar-no-history">{copy.noHistory(complete.length, lang)}</p>}
    {weekdayDays.length > 0 && !comparable && <p className="prep-note" data-testid="radar-within">{copy.withinRange(weekdayDays.length, lang)}</p>}
    <details className="prep-evidence"><summary>{copy.evidence[lang]}</summary>
      <p className="prep-note">{copy.rule[lang]}</p>
      <p className="prep-note" data-testid="radar-days">{weekdayDays.map((day) => dayLabel(day.day, lang)).join(', ') || '—'}</p>
      <p className="prep-note">{copy.basis[lang]}</p>
    </details>

    <h3 data-heading="subsection" style={{ marginTop: 18 }}><span className="heading-marker" aria-hidden="true"/>{dayRelation==='TODAY'?copy.conciseSimilarTitle[lang]:`${copy.selectedSimilarTitle[lang]} · ${current.day}`} · {terminal}</h3>
    <details className="prep-evidence"><summary>{copy.evidence[lang]}</summary>
      <p className="prep-note" data-testid="similar-scope">{copy.similarScope(current.day, eligible[0]?.day ?? null, eligible.at(-1)?.day ?? null, eligible.length, lang)}</p>
      <p className="prep-note">{copy.similarRule[lang]}</p><p className="prep-note">{copy.similarNote[lang]}</p>
    </details>
    {!similar.length ? <p className="prep-note" data-testid="similar-none">{copy.similarNone(eligible.length, lang)}</p>
      : <ComparisonCards similar enabled={lang==='ko'}>{similar.map((item) => {
        const lines = similarLines(item, current, lang);
        const isOpen = open === item.day.day;
        return <li key={item.day.day} data-day={item.day.day}>
          <div className="similar-date"><svg className="similar-calendar" viewBox="0 0 56 70" width="28" height="35" aria-hidden="true">
            <path d="M4 12 L45 12 L51 6 L10 6 Z" fill="#e5f5fc"/>
            <path d="M45 12 L51 6 L51 58 L45 64 Z" fill="#81b3cd"/>
            <path d="M4 12 H45 V64 H4 Z" fill="#d5ecf8"/>
            <path d="M4 12 H45 V22 H4 Z" fill="#b5d8d0"/>
            <path d="M13 5 V16 M34 5 V16" stroke="#81b3cd" strokeWidth="3"/>
            <text x="24" y="36" textAnchor="middle">{Number(item.day.day.slice(5,7))}</text>
            <text x="24" y="53" textAnchor="middle">{Number(item.day.day.slice(8,10))}</text>
          </svg>
          <strong>{shortDayLabel(item.day.day,current.day,lang)}</strong></div>
          {lang==='ko'?<>
            <div className="kt-current">{item.day.total.toLocaleString('ko-KR')}<span>편</span></div>
            <div className="kt-fact-heading"><span>항목</span><span>그날</span><span>{dayRelation==='TODAY'?'오늘':'선택일'}</span><span>증감</span></div>
            <ul className="similar-highlights">{similarHighlights(item,current,lang).map((fact,index)=>{
              if('text' in fact)return <li key={index}>{fact.text}</li>;
              const total=fact.label===copy.rows.total.ko;
              const label=total?'출발편':fact.label.replace('기타국적행','기타 국가').replace('중국(본토)행','중국 본토');
              return <li key={index}>
                <span>{label}</span><span>{fact.previous}</span><span>{fact.current}</span>
                {total?<CountChange delta={current.total-item.day.total} lang={lang} unit="편" integer format={n=>n.toLocaleString('ko-KR')}/>:
                <RateText lang={lang} text={fact.difference.replace(/^차이 /,'').replace(/^([+] |[+]|△ )0%p$/,'$1<1%p')}/>}
              </li>;
            })}</ul>
          </>:<>
          <ul className="similar-highlights">{similarHighlights(item,current,lang).map((fact,index)=><li key={index}>{'text' in fact?fact.text:<>{fact.label}: {dayRelation==='TODAY'?copy.today[lang]:copy.selectedDay[lang]} <strong>{fact.current}</strong> · {copy.thatDay[lang]} <strong>{fact.previous}</strong> · <RateText text={fact.difference} lang={lang}/></>}</li>)}</ul>
          <p className="prep-note similar-destination-note" data-testid="similar-destination-note">{similarDestinationNote(current,item.day,lang,dayRelation==='TODAY'?copy.today[lang]:copy.selectedDay[lang])}</p>
          </>}
          <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : item.day.day)} data-disclosure-trigger data-testid="similar-open"
            style={{ border: 0, padding: '8px 0',minHeight:44, background: 'transparent', color: 'var(--blue)', cursor: 'pointer', font: 'inherit' }}>{copy.conciseCompare[lang]}</button>
          {isOpen && <div data-testid="similar-table">
            {lang==='ko'&&<p className="prep-note similar-destination-note" data-testid="similar-destination-note">{similarDestinationNote(current,item.day,lang,dayRelation==='TODAY'?copy.today[lang]:copy.selectedDay[lang])}</p>}
            {lines.busiest && <p className="prep-note">{copy.busiest[lang]}: {lines.busiest}</p>}
            {item.missing.length > 0 && <p className="prep-note" data-testid="similar-missing">{copy.missingComparison[lang]}: {item.missing.map((name) => name === 'HOLIDAY' ? copy.holidayEvidence[lang] : copy.component[name as keyof typeof copy.component][lang]).join(', ')}</p>}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead><tr><th/><th style={{ textAlign: 'right' }}>{dayLabel(current.day, lang)}</th><th style={{ textAlign: 'right' }}>{dayLabel(item.day.day, lang)}</th></tr></thead>
              <tbody>
                <tr><th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{copy.rows.total[lang]}</th><td style={{ textAlign: 'right' }}>{current.total}</td><td style={{ textAlign: 'right' }}>{item.day.total}</td></tr>
                <tr><th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{copy.rows.east[lang]}</th><td style={{ textAlign: 'right' }}>{dayEastShare(current)}</td><td style={{ textAlign: 'right' }}>{item.day.sidesVersion === current.sidesVersion ? dayEastShare(item.day) : '—'}</td></tr>
                <tr><th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{copy.rows.peak[lang]}</th><td style={{ textAlign: 'right' }}>{peakText(current, lang)}</td><td style={{ textAlign: 'right' }}>{peakText(item.day, lang)}</td></tr>
                <tr><th scope="row" style={{ textAlign: 'left', fontWeight: 400 }}>{copy.rows.groups[lang]}</th><td style={{ textAlign: 'right' }}>{topGroups(current, lang)}</td><td style={{ textAlign: 'right' }}>{topGroups(item.day, lang)}</td></tr>
              </tbody>
            </table>
            <HourBars lang={lang} current={current} other={item.day}/>
          </div>}
        </li>;
      })}</ComparisonCards>}
  </div>;
}

function peakText(day: TerminalDay, lang: Lang): string {
  let best = -1, at = -1;
  day.hours.forEach((value, hour) => { if (value > best) { best = value; at = hour; } });
  return best > 0 ? dayHourSpan(at, lang) : '—';
}
