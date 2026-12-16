'use client';
import {useRef,useState} from 'react';
import {registeredGateRegions,type RegisteredBuilding} from '../lib/airport-gate-regions';
import type {MapFlight} from '../lib/airport-departure-map';
import {kstNowIsoOf} from '../lib/kst';
import {GlanceIcon} from './glance-icons';

const terminals={T1:'T1 본관',CONCOURSE:'탑승동',T2:'T2'};
const sides={WEST:'서편',CENTER:'중앙',EAST:'동편'};
const buildings=Object.keys(terminals) as RegisteredBuilding[];
const zones=Object.keys(sides) as (keyof typeof sides)[];
const registry=new Map(buildings.map(building=>{
  const rows=registeredGateRegions(building);
  return [building,zones.map(side=>{
    const gates=rows.filter(r=>r.side===side).map(r=>r.gate).sort((a,b)=>Number(a)-Number(b));
    return {side,gates};
  })];
}));

type PickerProps={scope:'all'|RegisteredBuilding;flights?:readonly MapFlight[];period:string};
export function GatePicker({scope,flights,period}: PickerProps) {
  const [terminal,changeTerminal]=useState<RegisteredBuilding>('T2');
  const building=scope==='all'?terminal:scope;
  const [area,changeArea]=useState(0);
  const areas=registry.get(building)!;
  const {gates,side}=areas[area];
  return <div className="kt-picker" role="group" aria-label="구역별 탑승구">
    {scope==='all'&&<div className="kt-buildings" role="group" aria-label="탑승 건물">
      {buildings.map(t=><button type="button" key={t} aria-pressed={t===building}
        onClick={()=>{changeTerminal(t);changeArea(0);}}>{terminals[t]}</button>)}
    </div>}
    <div className="kt-sides" role="group" aria-label="탑승구 번호 범위">
      {areas.map(({side,gates},i)=><button type="button" key={side}
        onClick={()=>changeArea(i)} aria-pressed={area===i}>
        <span>{sides[side]}</span><strong>{gates[0]}~{gates.at(-1)}번</strong>
      </button>)}
    </div>
    <NumberRail key={building+side} building={building} gates={gates} flights={flights} period={period}/>
  </div>;
}

function NumberRail({gates,building,flights,period}:Omit<PickerProps,'scope'>&{gates:string[];building:RegisteredBuilding}) {
  const rail=useRef<HTMLDivElement>(null);
  const [selected,select]=useState(0);
  const gate=gates[selected];
  const rows=flights?.filter(f=>f.building===building&&f.gate===gate)
    .sort((a,b)=>Date.parse(a.scheduledAt)-Date.parse(b.scheduledAt));
  function move(index:number,focus=false){
    const list=rail.current;
    const item=list?.children[index] as HTMLButtonElement|undefined;
    if(!list||!item)return;
    select(index);
    if(focus)item.focus({preventScroll:true});
    list.scrollTo({left:item.offsetLeft-(list.clientWidth-item.offsetWidth)/2,
      behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
  const arrow=(step:number)=><button className="kt-step" type="button" aria-label={step<0?'이전 탑승구':'다음 탑승구'}
    disabled={!gates[selected+step]} onClick={()=>move(selected+step)}><GlanceIcon name="right" size={18}/></button>;
  return <>
    <div className="kt-slider">
      {arrow(-1)}
      <div ref={rail} className="kt-numbers" role="group" aria-label="탑승구 번호">
        {gates.map((n,i)=><button type="button" key={n} aria-label={n+'번 탑승구'} aria-pressed={selected===i}
          onClick={()=>move(i)} onKeyDown={e=>{
            const target={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:gates.length-1}[e.key];
            if(target!==undefined){e.preventDefault();move(target,true);}
          }}>{n}</button>)}
      </div>
      {arrow(1)}
    </div>
    <div className="kt-schedule" aria-live="polite">
      <div><strong>{gate}번 탑승구</strong><span>{period}</span></div>
      {!rows?<p>출발편 자료를 확인할 수 없어요.</p>:!rows.length?<p>이 시간에 배정이 확인된 출발편이 없어요.</p>:
        rows.map(f=><div key={f.id}><time dateTime={f.scheduledAt}>{f.day==='NEXT_DAY'?'다음 날 ':''}{kstNowIsoOf(f.scheduledAt).slice(11,16)}</time>
          <span>{f.destination?.name||f.destinationCode||'목적지 미확인'}</span><b>{f.flightNumber}</b></div>)}
    </div>
  </>;
}

export function GateDisclosure({initialOpen=false,...props}:PickerProps & {initialOpen?:boolean}) {
  const [open,setOpen]=useState(initialOpen);
  return <details className="kt-gates" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>구역별 탑승구<GlanceIcon name="down" size={18}/></summary>
    {open&&<GatePicker {...props}/>}
  </details>;
}
