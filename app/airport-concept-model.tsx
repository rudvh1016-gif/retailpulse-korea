'use client';
import { useContext } from 'react';
import type { Lang } from './retailpulse-data';
import type { DepartureMap } from '../lib/airport-departure-map';
import { mapCopy as copy, windowText } from '../lib/airport-departure-map-copy';
import { buildingZoneCounts, selectedZoneShares } from '../lib/airport-zone-shares';
import { zoneShareCopy } from '../lib/airport-zone-share-copy';
import { airportModelScope } from '../lib/airport-model-scope';
import { AirportSceneModel, AirportSceneArtwork, airportLightingBasis } from './airport-scene-model';
import { gateIntervals, registeredGateRegions, type RegisteredBuilding } from '../lib/airport-gate-regions';
import {GatePicker} from './gate-picker';
import { AirportGateRegionRegister } from './airport-gate-region-register';



export function AirportConceptModel({ map, lang, evidence,compactEvidence=false,dayFlights,serviceDate }: { map: DepartureMap; dayFlights?:DepartureMap['flights']; serviceDate?:string; lang: Lang; evidence?: string;compactEvidence?:boolean }) {
  const artworkRoot=useContext(AirportSceneArtwork);
  const scope=map.buildingScope??map.terminal;
  const buildings: RegisteredBuilding[] = scope === 'all' ? ['T1','T2','CONCOURSE'] : [scope];
  const ranges = (side: 'WEST' | 'CENTER' | 'EAST') => buildings.map(building => {
    const gates = gateIntervals(registeredGateRegions(building).filter(gate => gate.side === side).map(gate => gate.gate));
    return gates ? (scope === 'all' ? copy.building[building][lang] + ' ' : '') + '(' + gates + ')' : '';
  }).filter(Boolean).join(' · ');
  const exactRanges=<div className="airport-concept-ranges">{(['WEST', 'CENTER', 'EAST'] as const).map(side => <div key={side} data-side={side}>{copy.side[side][lang]}<span className="airport-concept-gate-range" data-testid={`zone-range-${side}`}>{ranges(side)}</span></div>)}</div>;
  const denominator = map.sides.total;
  const shares = selectedZoneShares(map.sides);
  const perBuilding = scope === 'all' ? buildingZoneCounts(map) : null;
  const text = zoneShareCopy[lang];
  const unit = { ko: '편', en: ' flights', zh: '班', ja: '便' }[lang];
  const share = (side: 'EAST' | 'WEST' | 'CENTER' | 'UNVERIFIED') => shares[side] === null ? text.zero : `${shares[side].toFixed(0)}%`;
  const zoneNote=<p className="prep-note" data-testid="model-zone-note">{{ko:'동·서·중앙 구역 이름: 인천공항공사 위치 안내 기준 · 비율: 항공편 기준',en:'East / west / centre names: Incheon Airport location guidance · shares: flights',zh:'东／西／中央名称：仁川机场公社位置说明 · 比例：航班',ja:'東・西・中央の名称：仁川空港公社の位置案内 · 割合：便数'}[lang]}</p>;
  return <figure className="airport-concept-model" data-testid="airport-concept-model" data-denominator={denominator}>
    <figcaption className="airport-model-band" data-testid="airport-map-model-scope" data-terminal={scope}>{airportModelScope(scope,lang)} · {lang==='ko'&&map.window.startMin===0&&map.window.endMin===1440?copy.presets.DAY.ko:windowText(map.window, lang)}</figcaption>
    {!compactEvidence&&evidence && <p className="prep-note" data-testid="model-source-evidence">{evidence}</p>}
    <AirportSceneModel scope={scope} lang={lang} className="airport-concept-picture" showBasis={false}>
    {buildings.map(building => {
      const counts = perBuilding ? perBuilding[building] : map.sides;
      const buildingShares = selectedZoneShares(counts);
      const gatesPending = counts.total > 0 && counts.WEST + counts.CENTER + counts.EAST === 0;
      return <div key={building} className={`airport-concept-counts${perBuilding ? ' airport-concept-building-counts' : ''}`} data-building={building} data-denominator={counts.total} role="group" aria-label={`${copy.building[building][lang]} · ${gatesPending ? text.gatesPending : text.basis}`}>
        {gatesPending ? <div data-testid="model-gates-pending" style={{gridColumn:'1 / -1'}}><span className="airport-concept-zone-name">{{ko:'전체 출발편',en:'Total departure flights',zh:'全部出发航班',ja:'全出発便'}[lang]}</span><span className="airport-concept-zone-values"><strong>{counts.total.toLocaleString(lang==='zh'?'zh-CN':lang)}{unit}</strong><small>{text.gatesPending}</small></span></div> : (['WEST', 'CENTER', 'EAST'] as const).map(side => <div key={side} data-side={side}>
          <span className="airport-concept-zone-name">{copy.side[side][lang]}</span>
          <span className="airport-concept-zone-values"><strong>{counts[side]}{unit}</strong><small>{buildingShares[side] === null ? text.zero : `${buildingShares[side].toFixed(0)}%`}</small></span>
        </div>)}
      </div>;
    })}
    </AirportSceneModel>
    {lang==='ko'?<GatePicker key={serviceDate} scope={scope} flights={map.flights} dayFlights={dayFlights} endMin={map.window.endMin} period={windowText(map.window,lang)}/>:exactRanges}
    {!compactEvidence&&zoneNote}
    <AirportGateRegionRegister scope={scope} lang={lang}>
      {lang==='ko'&&exactRanges}
      {compactEvidence&&evidence&&<p className="prep-note" data-testid="model-source-evidence">{evidence}</p>}
      {compactEvidence&&zoneNote}
      <p className="prep-note" data-testid="model-share-basis">{text.concept} {text.basis} ({denominator}{unit}) {text.rounding}</p>
      {perBuilding && <p className="prep-note" data-testid="model-building-share-basis">{{ko:'각 그림의 비율은 해당 건물의 전체 출발편 기준이며 위치 미확인 편을 포함합니다. 건물 미정은 어느 그림에도 배정하지 않습니다.',en:'Each picture uses its own building’s total departures, including unverified zones. Unknown buildings are not assigned to a picture.',zh:'每幅图的比例以该建筑的全部出发航班为分母，包含位置未确认航班。建筑未定航班不分配到任何图中。',ja:'各図の割合はその建物の全出発便が分母で、位置未確認便も含みます。建物未定の便は各図に割り当てません。'}[lang]} {buildings.map(building => `${copy.building[building][lang]} ${perBuilding[building].total}${unit}`).join(' · ')}</p>}
      {map.flights.some(f=>f.side==='UNVERIFIED'&&f.gate) && <p className="prep-note" data-testid="model-unverified-gate-numbers">{{ko:'선택한 시간의 위치 미확인 운항 게이트',en:'Unverified active gates in the selected window',zh:'所选时段位置未确认的运行登机口',ja:'選択時間の位置未確認運航搭乗口'}[lang]}: {[...new Set(map.flights.filter(f=>f.side==='UNVERIFIED'&&f.gate).map(f=>`${f.building} ${f.gate}`))].join(', ')}</p>}
      <p className="prep-note">{artworkRoot ? {ko:'구조 이해를 위한 모형 · 항공기 위치는 실제 운항 현황이 아닙니다',en:'Illustrative model · aircraft positions do not show actual operations',zh:'结构示意图 · 飞机位置不代表实际运行状态',ja:'構造理解用の模型 · 航空機の位置は実際の運航状況ではありません'}[lang] : airportLightingBasis(lang)}</p>
    </AirportGateRegionRegister>
    <p className="prep-note" data-testid="model-unverified-share">{copy.side.UNVERIFIED[lang]} {map.sides.UNVERIFIED}{unit} · {share('UNVERIFIED')}{map.concourse !== null ? ` · ${copy.concourse[lang]} ${map.concourse}${unit}` : ''}</p>
  </figure>;
}
