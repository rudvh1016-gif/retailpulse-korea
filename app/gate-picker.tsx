'use client';
import {useLayoutEffect,useMemo,useRef,useState} from 'react';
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

type PickerProps={
  scope:'all'|RegisteredBuilding;
  flights?:readonly MapFlight[];
  period:string;
  dayFlights?:readonly MapFlight[];
  endMin?:number;
};
type GateChoice={building:RegisteredBuilding;area:number;gate:string};
const choices=buildings.flatMap(building=>registry.get(building)!.flatMap(({gates},area)=>
  gates.map(gate=>({building,area,gate}))));
const byDeparture=(a:MapFlight,b:MapFlight)=>Date.parse(a.scheduledAt)-Date.parse(b.scheduledAt);
const clockOf=(flight:MapFlight)=>kstNowIsoOf(flight.scheduledAt).slice(11,16);

export function GatePicker(props: PickerProps) {
  // A new window must not inherit an empty gate from a previous time or terminal.
  return <GateSelection key={props.scope+props.period} {...props}/>;
}

function GateSelection({scope,flights,period,dayFlights,endMin}:PickerProps){
  const [manual,setManual]=useState<Partial<GateChoice>>({});
  const schedules=useMemo(()=>{
    const groups=new Map<string,MapFlight[]>();
    for(const f of flights??[]){
      if(!f.gate)continue;
      const key=f.building+':'+f.gate;
      const rows=groups.get(key)??[];
      rows.push(f);
      groups.set(key,rows);
    }
    for(const rows of groups.values())rows.sort(byDeparture);
    return groups;
  },[flights]);
  const available=choices.filter(c=>(scope==='all'||scope===c.building)&&schedules.has(c.building+':'+c.gate));
  const building=scope==='all'?(manual.building??available.find(c=>c.building==='T2')?.building??available[0]?.building??'T2'):scope;
  const inBuilding=available.filter(c=>c.building===building);
  const area=manual.area??inBuilding[0]?.area??0;
  const areas=registry.get(building)!;
  const {gates,side}=areas[area];
  const local=inBuilding.filter(c=>c.area===area);
  const options=local.length?local:inBuilding.length?inBuilding:available;
  const first=options.sort((a,b)=>byDeparture(schedules.get(a.building+':'+a.gate)![0],schedules.get(b.building+':'+b.gate)![0]))[0];
  const gate=manual.gate??(local.length?first.gate:gates[0]);
  const rows=flights?schedules.get(building+':'+gate)??[]:undefined;
  // A later departure is always separate from the counts for the chosen window.
  const later=rows?.length===0&&endMin!==undefined&&endMin<1440?dayFlights?.filter(f=>{
    if(f.building!==building||f.gate!==gate||f.day!=='SERVICE_DATE')return false;
    const [h,m]=clockOf(f).split(':').map(Number);
    return h*60+m>=endMin;
  }).sort(byDeparture)[0]:undefined;
  return <div className="kt-picker" role="group" aria-label="구역별 탑승구">
    {scope==='all'&&<div className="kt-buildings" role="group" aria-label="탑승 건물">
      {buildings.map(t=><button type="button" key={t} aria-pressed={t===building}
        onClick={()=>setManual({building:t})}>{terminals[t]}</button>)}
    </div>}
    <div className="kt-sides" role="group" aria-label="탑승구 번호 범위">
      {areas.map(({side,gates},i)=><button type="button" key={side}
        onClick={()=>setManual({building,area:i})} aria-pressed={area===i}>
        <span>{sides[side]}</span><strong>{gates[0]}~{gates.at(-1)}번</strong>
      </button>)}
    </div>
    <NumberRail key={building+side} gates={gates} assigned={new Set(local.map(c=>c.gate))}
      selected={gates.indexOf(gate)} select={i=>setManual({building,area,gate:gates[i]})}/>
    <div className="kt-schedule" aria-live="polite">
      <div><strong>{gate}번 탑승구</strong><span>{period}</span></div>
      {!rows?<p>출발편 자료를 확인할 수 없어요.</p>:!rows.length?<>
        <p>{endMin===undefined?'배정된 출발편 없음':'이 시간대 출발편 없음'}</p>
        {later&&<div className="kt-next-flight"><time dateTime={later.scheduledAt}>다음 출발 {clockOf(later)}</time>
          <span>{later.destination?.name||later.destinationCode}</span><b>{later.flightNumber}</b></div>}
        {first&&<button className="kt-gate-suggestion" type="button" onClick={()=>setManual(first)}>
          {building!==first.building?terminals[first.building]+' ':''}{sides[zones[first.area]]} {first.gate}번 · {clockOf(schedules.get(first.building+':'+first.gate)![0])} 보기
          <GlanceIcon name="right" size={16}/>
        </button>}
      </>:rows.map(f=><div key={f.id}><time dateTime={f.scheduledAt}>{f.day==='NEXT_DAY'?'다음 날 ':''}{clockOf(f)}</time>
        <span>{f.destination?.name||f.destinationCode||'목적지 미확인'}</span><b>{f.flightNumber}</b></div>)}
    </div>
  </div>;
}

function NumberRail({gates,assigned,selected,select}:{gates:string[];assigned:Set<string>;selected:number;select:(index:number)=>void}) {
  const rail=useRef<HTMLDivElement>(null);
  const initialized=useRef(false);
  useLayoutEffect(()=>{
    const list=rail.current;
    const item=list?.children[selected] as HTMLButtonElement|undefined;
    if(!list||!item)return;
    list.scrollTo({left:item.offsetLeft-(list.clientWidth-item.offsetWidth)/2,
      behavior:!initialized.current||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    initialized.current=true;
  },[selected]);
  function move(index:number,focus=false){
    const list=rail.current;
    const item=list?.children[index] as HTMLButtonElement|undefined;
    if(!list||!item)return;
    select(index);
    if(focus)item.focus({preventScroll:true});
  }
  const arrow=(step:number)=><button className="kt-step" type="button" aria-label={step<0?'이전 탑승구':'다음 탑승구'}
    disabled={!gates[selected+step]} onClick={()=>move(selected+step)}><GlanceIcon name="right" size={18}/></button>;
  return <>
    <div className="kt-slider">
      {arrow(-1)}
      <div ref={rail} className="kt-numbers" role="group" aria-label="탑승구 번호">
        {gates.map((n,i)=><button type="button" key={n} data-assigned={assigned.has(n)} aria-label={n+'번 탑승구'} aria-pressed={selected===i}
          onClick={()=>move(i)} onKeyDown={e=>{
            const target={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:gates.length-1}[e.key];
            if(target!==undefined){e.preventDefault();move(target,true);}
          }}>{n}</button>)}
      </div>
      {arrow(1)}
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
