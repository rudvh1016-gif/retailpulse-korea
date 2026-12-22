"use client";
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { FLOW_HOURS, flowLayout, type FlowBand } from "../lib/airport-flow-geometry";
import type { Lang } from "./retailpulse-data";
import type { FlowReference } from "./airport-passenger-stats-client";
import { airportModelScope } from '../lib/airport-model-scope';
import { AirportSceneModel } from './airport-scene-model';
// Styles live in app/airport-visual.css, imported once by
// app/airport-departure-overview.tsx (always in the app bundle). Importing it
// here too would break the node tests that load live-signals.tsx.

/** Published hourly values as flat columns; gaps, terminal layers and keyboard readings stay exact. */
const copy = {
  past: { ko: "지난 시간대", en: "Elapsed hours", zh: "已过时段", ja: "経過した時間帯" },
  ahead: { ko: "남은 시간대", en: "Hours ahead", zh: "剩余时段", ja: "残りの時間帯" },
  peak: { ko: "피크", en: "Peak", zh: "高峰", ja: "ピーク" },
  unit: { ko: "명", en: "", zh: "人", ja: "人" },
  concept: { ko: "공항 그림은 개념 모형이며 막대 높이는 공식 예상 승객 수입니다.", en: "The airport image is conceptual; bar heights show official forecast passengers.", zh: "机场图像是概念模型；柱高表示官方预测旅客数。", ja: "空港の図は概念模型です。柱の高さは公式予測旅客数です。" },
} as const;

const kstClock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hour12: false });
/** Rough text width at 11px: CJK glyphs are square, Latin digits are narrow. */
const textWidth = (text: string) => [...text].reduce((sum, ch) => sum + (ch > "⺀" ? 11 : /[0-9]/.test(ch) ? 6.4 : /[ ·~–:]/.test(ch) ? 3.4 : 6.2), 0);

export function AirportFlowFigure({ chartId, timeline, layers = null, lang = "ko", terminal = 'all', showModel = true, peakStartAt, nowBandStart, nowBandProgress, nowLabel, numberLocale, label, reference = null }: {
  chartId?: string;
  timeline: ReadonlyArray<FlowBand>;
  layers?: Record<string, ReadonlyArray<FlowBand> | undefined> | null;
  lang?: Lang;
  terminal?: 'all' | 'T1' | 'T2';
  showModel?: boolean;
  peakStartAt: string | null;
  nowBandStart: string | null;
  nowBandProgress: number | null;
  nowLabel: string;
  numberLocale: string;
  label: string;
  /** Past official actuals per hour (whole airport), drawn as a grey reference line; never a forecast error. */
  reference?: FlowReference | null;
}) {
  const departures = chartId === "airport-hourly-comparison";
  const figureRef = useRef<HTMLElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(720);
  useLayoutEffect(() => {
    const figure = figureRef.current;
    if (!figure || typeof ResizeObserver === "undefined") return;
    const measure = () => setWidth(Math.max(240, Math.round(figure.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(figure);
    return () => observer.disconnect();
  }, []);
  const height = width < 560 ? 184 : 224;
  const [compare,setCompare]=useState(false);
  const referenceMax = reference && compare ? Math.max(0, ...reference.hours.map((hour) => hour.value)) : 0;
  const layout = useMemo(() => flowLayout({ timeline, layers, width, height, peakStartAt, nowBandStart, nowBandProgress, scaleFloor: referenceMax }),
    [timeline, layers, width, height, peakStartAt, nowBandStart, nowBandProgress, referenceMax]);
  const hourOf = (iso: string) => Math.round((Date.parse(iso) - layout.dayStart) / 3_600_000);
  const referenceHours = reference ? [...reference.hours].sort((a, b) => a.startHour - b.startHour) : [];
  const referenceLine = referenceHours.map((hour, index) => {
    const x = layout.left + (hour.startHour + hour.endHour) / 2 / 24 * (layout.right - layout.left);
    const y = layout.base - hour.value / layout.maxBand * (layout.base - layout.top);
    return `${index > 0 && referenceHours[index - 1].endHour === hour.startHour ? 'L' : 'M'}${x},${y}`;
  }).join(' ');
  const referenceAt = (iso: string) => !compare?null:reference?.hours.find((hour) => hour.startHour === hourOf(iso)) ?? null;

  // Touch ends with pointerleave. Keep the focused hour independently of mouse hover.
  const [pointerStart, setPointerStart] = useState<string | null>(null);
  const [focusedStart, setFocusedStart] = useState<string | null>(null);
  // Mobile Safari does not consistently focus SVG rectangles on a tap.
  // Remember the touched interval separately from transient hover/focus.
  const [touch,setTouch]=useState<{start:string;scope:string}|null>(null);
  const selectedStart=touch?.scope===terminal?touch.start:null;
  const index = layout.bands.findIndex(band => band.start === (pointerStart ?? selectedStart ?? focusedStart));
  const active = layout.bands[index];
  const hover = active ? {
    index, x: active.mid, y: layout.base - active.value / layout.maxBand * (layout.base - layout.top),
  } : null;
  const readBand = (event:ReactPointerEvent<SVGSVGElement>) => {
    const svg=svgRef.current;
    if(!svg||!event.isPrimary)return;
    const direct=event.pointerType!=='mouse';
    if(direct&&event.type==='pointermove'&&!event.buttons)return;
    const box=svg.getBoundingClientRect();
    const x=(event.clientX-box.left)*width/Math.max(box.width,1);
    const band=layout.bands.find(b=>x>=b.x&&x<b.x+b.width);
    if(!direct){if(event.type==='pointerdown'&&band)setTouch({start:band.start,scope:terminal});setPointerStart(band?.start??null);return;}
    setPointerStart(null);
    setFocusedStart(null);
    setTouch(band?{start:band.start,scope:terminal}:null);
  };
  const clearSelection=()=>{setTouch(null);setFocusedStart(null);setPointerStart(null);};

  const numberFormat = useMemo(() => new Intl.NumberFormat(numberLocale), [numberLocale]);
  const clock = (iso: string) => kstClock.format(new Date(iso));
  const people = (value: number) => numberFormat.format(Math.round(value));
  const unit = copy.unit[lang];
  const { left, right, top, base } = layout;
  const clampX = (x: number, half: number) => Math.min(right - half, Math.max(left + half, x));

  const nowBand = layout.now ? layout.bands[layout.now.index] : null;

  // On touch screens keep the number outside the plot and clear of the finger.
  const readingBelow=!!active&&selectedStart===active.start&&!pointerStart;
  const peakText = layout.peak ? `${copy.peak[lang]} ${people(layout.peak.value)}` : "";
  const peakAnchor = layout.peak ? (layout.peak.x > right - 60 ? "end" : layout.peak.x < left + 60 ? "start" : "middle") : "middle";

  const tip = hover ? (() => {
    const band = layout.bands[hover.index];
    const end=band.end===layout.bands.at(-1)?.end&&clock(band.end)==='00:00'?'24:00':clock(band.end);
    const lines = departures?[`${clock(band.start)}–${end}   ${people(band.value)}${unit}`]:[`${clock(band.start)} ~ ${end} KST`, `${people(band.value)}${unit}`];
    if (layout.stacked&&(!departures||compare)) lines.push(layout.layers.map((layer) => `${layer.key} ${people(layer.values[hover.index])}`).join(" · "));
    const past = referenceAt(band.start);
    if (past && reference) lines.push(`${reference.short} ${people(past.value)}${unit}`);
    const w = Math.max(...lines.map(textWidth)) + 20, h = 12 + lines.length * 15;
    const x = clampX(hover.x, w / 2);
    const above = hover.y - 16 - h >= top - 30;
    const y = above ? hover.y - 16 - h : Math.min(base - h, hover.y + 16);
    return { lines, w, h, x, y };
  })() : null;

  return <figure className="av-figure airport-flow" ref={figureRef} role="group" aria-label={label} data-bands={layout.bands.length} data-chart-material="ink-silver">
    <p className="airport-model-scope" data-testid="airport-model-scope" data-terminal={terminal}>{airportModelScope(terminal,lang)}</p>
    {showModel && <AirportSceneModel scope={terminal} lang={lang} className="airport-hourly-concept"/>}
    {reference&&<button className="flow-compare-toggle" type="button" aria-pressed={compare} onClick={()=>setCompare(!compare)}>
      <i aria-hidden="true"/>{reference.label}
    </button>}
    {/* No role="img" here: the figure itself is the labelled group, and the band
        rects inside are real keyboard stops that an image role would hide. */}
    <svg id={chartId} ref={svgRef} width="100%" height={height} viewBox={`0 0 ${width} ${height}`}
      data-day-left={left} data-day-width={right - left}
      onPointerDown={readBand} onPointerMove={readBand} onPointerLeave={() => setPointerStart(null)}
      onPointerCancel={clearSelection} onKeyDown={e=>{if(e.key==='Escape')clearSelection();}}>
      <g className="airport-hourly-prisms" aria-hidden="true" pointerEvents="none">
        {layout.bands.map((band, index) => {
          const barHeight = band.value / layout.maxBand * (base - top);
          const w = band.width * .48, x = band.mid-w/2;
          const y = base - barHeight;
          const finish = band.now ? "now" : layout.now && band.x >= layout.now.x ? "ahead" : "elapsed";
          const lower = layout.stacked ? layout.layers[0].values[index] / layout.maxBand * (base - top) : 0;
          return barHeight > 0 && <g className="chart-fill-y-svg" key={`${band.start}-${barHeight}-${lower}`} data-start={band.start} data-value={band.value} data-height={barHeight} data-finish={finish}>
            <rect x={x} y={y} width={w} height={barHeight} rx={Math.min(1.5,barHeight/2)} data-active={active===band||undefined} style={{fill:departures?(active===band||band.peak?'var(--kt-peak,#074cc9)':'var(--kt-bar,#4483ee)'):finish==='now'?'#80b2a4':finish==='ahead'?'#aec5d8':'#43617f'}}/>
            {!departures&&lower>0&&<rect x={x} y={base-lower} width={w} height={lower} style={{fill:band.now?'#b8d6ca':'#7194b2'}}/>}
          </g>;
        })}
      </g>
      {reference && compare && <g className="airport-flow-reference" aria-hidden="true" pointerEvents="none" data-month={reference.month}>
        <path d={referenceLine} fill="none" stroke="#7d858c" strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" strokeLinecap="round" />
      </g>}
      <line className="av-rule airport-flow-base" x1={left} x2={right} y1={base} y2={base} />
      <g className="airport-flow-hours">
        {layout.ticks.map((tick) => <text key={tick.hour} x={tick.x} y={base + 17} textAnchor={tick.hour === FLOW_HOURS[0] ? "start" : tick.hour === FLOW_HOURS.at(-1) ? "end" : "middle"}>{String(tick.hour).padStart(2, "0")}</text>)}
      </g>

      {layout.peak && <g className="airport-flow-mark airport-flow-peak" data-start={layout.peak.start}>
        <circle cx={layout.peak.x} cy={layout.peak.y} r={2.5} style={{fill:'#43617F'}} />
        <text x={clampX(layout.peak.x, 0)} y={Math.max(top - 6, layout.peak.y - 12)} textAnchor={peakAnchor}>{peakText}</text>
      </g>}
      {layout.now && <g className="airport-flow-mark airport-flow-now-group">
        <line className="av-now airport-flow-now" x1={layout.now.x} x2={layout.now.x} y1={top - 14} y2={base} data-now-label={nowLabel} />
        <text className="airport-flow-now-label" x={left} y={18} textAnchor="start">{nowLabel}</text>
        {nowBand&&<text className="airport-flow-now-value" x={right} y={18} textAnchor="end">{people(nowBand.value)}{unit} · KST</text>}
      </g>}

      {hover && tip && (departures||!readingBelow) && <g className="airport-flow-tip" pointerEvents="none">
        <line x1={hover.x} x2={hover.x} y1={top} y2={base} />
        <circle cx={hover.x} cy={hover.y} r={4.5} />
        <rect x={tip.x - tip.w / 2} y={tip.y} width={tip.w} height={tip.h} rx={9} />
        {tip.lines.map((line, index) => <text key={index} x={tip.x} y={tip.y + 17 + index * 15} textAnchor="middle" className={index === 1 ? "strong" : undefined}>{line}</text>)}
      </g>}

      {/* The full column is a target, including short bars. Missing hours remain empty. */}
      {layout.bands.map(band => <rect key={band.start} className={["airport-flow-band", band.now ? "now" : "", band.peak ? "peak" : ""].filter(Boolean).join(" ")}
        x={band.x} y={top} width={band.width} height={base - top} tabIndex={0} pointerEvents="all" cursor="pointer"
        onClick={event => {event.currentTarget.focus({preventScroll:true});setTouch({start:band.start,scope:terminal});}}
        onFocus={()=>{setPointerStart(null);setFocusedStart(band.start);}}
        onKeyUp={e=>{if(e.key==='Tab')setTouch(null);}}
        onBlur={() => setFocusedStart(null)}
        onKeyDown={event => {
          if (event.key === "Escape") { clearSelection(); event.currentTarget.blur(); }
          if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
            event.preventDefault();
            const next=event.key==='ArrowLeft'?event.currentTarget.previousElementSibling:event.currentTarget.nextElementSibling;
            if(next instanceof SVGRectElement){clearSelection();next.focus();}
          }
        }}
        data-active={active===band||undefined} data-start={band.start} aria-label={`${clock(band.start)} ~ ${clock(band.end)} KST · ${people(band.value)}${referenceAt(band.start) && reference ? ` · ${reference.short} ${people(referenceAt(band.start)!.value)}` : ""}`}>
      </rect>)}
    </svg>
    <div className="kt-hour-reading" data-touch={readingBelow||undefined} role="status" aria-live="polite" aria-atomic="true">
      {active?<><span>{clock(active.start)}–{hourOf(active.end)===24?'24:00':clock(active.end)}</span>
        <strong>{people(active.value)}{unit}</strong>
        {readingBelow&&tip?.lines.slice(departures?1:2).map(line=><small key={line}>{line}</small>)}</>:
        <span>{({ko:'시간별 예상 인원',en:'Tap or slide to see the passenger count',zh:'点按或滑动查看人数',ja:'タップまたはスライドで人数を確認'})[lang]}</span>}
    </div>
    <ul className="av-legend airport-flow-legend">
      {reference&&compare&&<li data-testid="airport-flow-forecast-legend"><i style={{background:'#4483ee',blockSize:8,alignSelf:'center'}}/>{({ko:'선택일 공식 예상',en:'Official forecast for selected day',zh:'所选日官方预测',ja:'選択日の公式予測'})[lang]}</li>}
      {!departures && layout.now && <li><i className="past" />{copy.past[lang]}</li>}
      {!departures && layout.now && <li><i className="ahead" />{copy.ahead[lang]}</li>}
      {layout.stacked && !departures && layout.layers.map((layer, index) => <li key={layer.key}><i className={index === 0 ? "stack-lower" : "stack-upper"} />{layer.key}</li>)}
      {reference && compare && <li data-testid="airport-flow-reference-legend"><i className="reference" style={{ background:"none",borderTop:"2px dashed #7d858c",inlineSize:20,alignSelf:"center" }} />{reference.label}</li>}
    </ul>
    {reference && <details className="airport-flow-reference-details"><summary>{({ko:'비교 기준',en:'Grey-line reference',zh:'查看灰线依据',ja:'灰色線の基準を見る'})[lang]}</summary><p className="prep-note airport-flow-reference-note">{reference.note} <a href="https://www.data.go.kr/data/15095070/openapi.do" target="_blank" rel="noreferrer">{({ko:'출처: 인천국제공항공사',en:'Source: Incheon International Airport Corporation',zh:'来源：仁川国际机场公社',ja:'出典: 仁川国際空港公社'})[lang]} ↗</a></p></details>}
    {showModel && <p className="prep-note airport-hourly-model-note">{copy.concept[lang]}</p>}
  </figure>;
}
