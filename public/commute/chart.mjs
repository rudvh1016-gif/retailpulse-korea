window.koretailChart=koretailChart;
export function koretailChart(el,cfg){
 const $=s=>el.querySelector(s),all=s=>[...el.querySelectorAll(s)];
 const formatters=[0,2].map(n=>new Intl.NumberFormat('ko-KR',{minimumFractionDigits:n,maximumFractionDigits:2}));const num=(n,rate=false)=>formatters[+rate].format(n);
 const round=x=>Math.round(x*100)/100,ds=cfg.days.map(d=>d.date.slice(5).replace('-','.'));
 let data=cfg.values,rate=cfg.rate,caption=cfg.caption,bar=cfg.mode||false,pick=cfg.index??0;
 const mark=(abs=false,i=pick)=>num(abs?Math.abs(data[i]):data[i],rate);
 const label=i=>ds[i],signed=n=>(n>0?'+':n<0?'−':'')+num(Math.abs(n),rate);
 const button=(b,t)=>`<button type="button" aria-pressed="${bar===b}" data-view="${b?'daily':'line'}">${t}</button>`;
 el.innerHTML=`<div class="kt6" data-kind="${rate?'rate':'price'}">
 <div class="k6head"><div class="k6context"></div><div class="k6modes" role="group" aria-label="비교 기준">${button(false,'7일 흐름')}${button(true,'전날 비교')}</div></div>
 <div class="k6read" aria-live="polite" aria-atomic="true"><div class="k6value"></div><div class="k6change"></div></div>
 <div class="k6stage"><div class="k6canvas" aria-hidden="true"><div class="k6grid"></div><div class="k6drawing"></div><span class="k8tag"></span></div>
 <div class="k6dates" role="group" aria-label="날짜 선택">${ds.map((d,i)=>`<button type="button" data-idx="${i}" data-day="${i}"><span>${+d.slice(3)}일</span></button>`).join('')}</div></div>
 <div class="k6ext"><button type="button" data-hi="0"></button><button type="button" data-hi="1"></button></div></div>`;
 const root=$('.kt6'),stage=$('.k6stage'),canvas=$('.k6canvas'),draw=$('.k6drawing'),buttons=all('[data-idx]');
 const slow=()=>matchMedia('(prefers-reduced-motion:reduce)').matches||cfg.slow?.();
 let w=0,h=0,pts=[],xstart=0,step=0,minIndex,maxIndex,gesture=null;
 const svgNum=x=>Math.round(x*100)/100,uid='wash'+(cfg.home?'H':'C');
 const curve=points=>{
  let s='M'+points[0].join(' ');
  for(let j=1;j<points.length;j++){
   const [x,y]=points[j],[u,v]=points[j-1];
   const slope=k=>{if(!k)return (points[1][1]-points[0][1])*.86;if(k===6)return (points[6][1]-points[5][1])*.86;
   const l=points[k][1]-points[k-1][1],r=points[k+1][1]-points[k][1];return l*r<=0?0:2*l*r/(l+r)};

   s+=` C${svgNum(u+step/3)} ${svgNum(v+slope(j-1)/3)},${svgNum(x-step/3)} ${svgNum(y-slope(j)/3)},${x} ${y}`;
  }return s;
 };
 function plot(animate){
  root.classList.toggle('k6bar',bar);root.classList.toggle('k6still',!!slow());
  root.dataset.kind=rate?'rate':'price';
  root.classList.toggle('k6wide',num(Math.max(...data),rate).length>=11);
  all('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.view==='daily')===bar)));
  const vals=data,valid=data;
  w=canvas.clientWidth;h=canvas.clientHeight;
  if(w<50||h<50)return;
  const low=Math.min(...valid),high=Math.max(...valid);
  minIndex=vals.indexOf(low);maxIndex=vals.indexOf(high);
  const y1=bar?18:29,y2=h-16,range=high-low||.01;
  step=w/7;xstart=step/2;
  const y=v=>high===low?h/2:y1+(high-v)*(y2-y1)/range;
  pts=vals.map((v,i)=>[svgNum(xstart+i*step),svgNum(y(v))]);
  $('.k6grid').innerHTML=[y1,(y1+y2)/2,y2].map(v=>`<i style="top:${v}px"></i>`).join('');
  const path=curve(pts);
  const content=`<defs><linearGradient id="${uid}" x1="0" x2="0" y1="0" y2="1">
    <stop stop-color="var(--k6ink)" stop-opacity=".19"/><stop offset="1" stop-color="var(--k6ink)" stop-opacity=".005"/></linearGradient>
    <clipPath id="${uid}clip"><rect class="k8clip" y="0" height="${h}"/></clipPath></defs>
    <path class="k8base" d="${path}" fill="none" stroke="var(--k8fade)" stroke-width="2.6" stroke-linecap="round"/>
    <g clip-path="url(#${uid}clip)">
     <path d="${path}V${h}H${pts[0][0]}Z" fill="url(#${uid})"/>
     <path class="k6line" d="${path}" stroke="var(--k6ink)" stroke-width="3.1" stroke-linecap="round" fill="none" pathLength="1"/>
    </g>
    ${[0,1].map(n=>`<g class="k8pin p${n}"><line stroke="var(--k6ink)" opacity=".42" stroke-dasharray="3 3" y1="6" y2="${h}" /><circle r="${n?10:7}" fill="var(--k6ink)" opacity=".12"/><circle r="${n?5.3:4.3}" fill="${n?'var(--k6ink)':'var(--k6bg)'}" stroke="${n?'var(--k6bg)':'var(--k6ink)'}" stroke-width="2.2"/></g>`).join('')}`;
  draw.innerHTML=`<svg class="${animate&&!slow()?'k6enter':''}" viewBox="0 0 ${w} ${h}" width="100%" height="100%"><g style="clip-path:inset(-10px 0 0 0)">${content}</g></svg>`;
  buttons.forEach((b,j)=>b.setAttribute('aria-label',label(j)+' '+mark(false,j)+'원, '+(bar?'전날과 비교':'마지막 날과 비교')));
  $('.k6dates').setAttribute('aria-label',bar?'전날과 비교할 날짜':'마지막 날과 비교할 날짜');
  render();
 }
 function render(){
  if(!pts.length)return;
  const i=pick,main=bar?i:6,ref=bar?i-1:i;
  const gap=ref<0?null:round(data[main]-data[ref]),pct=ref>=0&&data[ref]>0?round(Math.abs(gap)*100/data[ref]):null;
  $('.k6context').textContent=label(main)+' · '+caption;
  const total=mark(false,main);
  if($('.k6value').dataset.n!==total){$('.k6value').innerHTML=total+'<span>원</span>';$('.k6value').dataset.n=total}
  const delta=$('.k6change');
  delta.dataset.sign=gap>0?'up':gap<0?'down':'even';
  delta.innerHTML=ref<0?'전날 자료가 없어 비교할 수 없어요':ref===main?'비교할 날짜를 선택하세요':`<span>${label(ref)} 대비</span> <b>${gap?signed(gap)+'원':'변동 없음'}</b>${gap&&pct!=null?' <em>('+(gap<0?'−':'+')+num(pct,true)+'%)</em>':''}`;
  const a=Math.max(0,ref),x=pts[a][0],end=pts[main][0],clip=$('.k8clip');
  clip.setAttribute('x',bar?x-1:0);clip.setAttribute('width',bar?end-x+2:w);
  [a,main].forEach((d,j)=>{
    const [cx,cy]=pts[d],pin=$('.p'+j);
    pin.style.transform=`translate(${cx}px,${cy}px)`;
    pin.style.opacity=j||a!==main?1:0;
    pin.firstElementChild.setAttribute('y2',h-cy);
  });
  const tag=$('.k8tag');
  tag.hidden=bar||i===main;
  if(!tag.hidden){
    const t=mark(false,i)+'원',wid=Math.min(w,Math.ceil(t.length*7.5+17));
    const left=Math.max(0,Math.min(w-wid,x-wid/2));
    const ceiling=Math.min(...pts.filter(([u])=>u>=left-step*.65&&u<=left+wid+step*.65).map(p=>p[1]));
    tag.textContent=t;tag.style.width=wid+'px';tag.style.transform=`translate(${left}px,${Math.max(0,ceiling-28)}px)`;
  }
  buttons.forEach((b,j)=>{b.setAttribute('aria-pressed',String(i===j));b.classList.toggle('k8ref',j===(bar?ref:main))});
  all('[data-hi]').forEach((b,j)=>{
    const d=bar?(j?main:ref):(j?maxIndex:minIndex),name=bar?(j?'선택일':'전날'):(j?'최고':'최저');
    b.dataset.to=d;b.disabled=d<0||(bar&&j===1);
    b.innerHTML=`<span>${name}<small>${d>=0?label(d):''}</small></span><b>${d>=0?mark(false,d)+'원':'확인 중'}</b>`;
    b.setAttribute('aria-pressed',String(d===i));
  });
 }
 function choose(j,force=false){
  j=Math.min(6,Math.max(0,j));if(j===pick&&!force)return;
  pick=j;render();cfg.onSelect?.(pick,bar);
 }
 root.addEventListener('click',ev=>{
  const b=ev.target.closest('button');if(!b)return;
  if(b.hasAttribute('data-view')){
    const next=b.dataset.view==='daily';if(bar===next)return;bar=next;if(bar&&pick===0)pick=6;plot(true);cfg.onSelect?.(pick,bar);
  }else if(b.hasAttribute('data-day')&&ev.detail===0)choose(+b.dataset.day);
  else if(b.hasAttribute('data-hi'))choose(+b.dataset.to);

 });
 // Preview a stored rate without changing the user's selected comparison.
 if(cfg.home && rate){
  const tip=document.createElement('span');
  tip.setAttribute('role','tooltip');
  tip.style.cssText='position:absolute;top:0;max-width:100%;box-sizing:border-box;padding:4px 8px;border-radius:6px;background:var(--k6ink);color:var(--k6bg);font-size:12px;pointer-events:none;z-index:4';
  stage.addEventListener('pointermove',ev=>{
   if(gesture||ev.pointerType!=='mouse'||ev.buttons!==0)return;
   const rect=stage.getBoundingClientRect(),x=ev.clientX-rect.left;
   const i=Math.max(0,Math.min(6,Math.floor(x/rect.width*7)));
   tip.textContent=cfg.days[i].date.replaceAll('-','/')+' · '+mark(false,i)+' KRW / USD';
   if(!tip.isConnected)stage.append(tip);
   const width=tip.getBoundingClientRect().width;
   tip.style.left=Math.max(0,Math.min(rect.width-width,x-width/2))+'px';
  });
  for(const event of ['pointerleave','pointerdown','pointercancel','keydown'])stage.addEventListener(event,()=>tip.remove());
 }
 function pickFrom(ev){const rect=gesture.rect;choose(Math.floor((ev.clientX-rect.left)/rect.width*7))}
 stage.addEventListener('pointerdown',ev=>{
  if(!ev.isPrimary||ev.button!==0)return;
  gesture={rect:stage.getBoundingClientRect(),id:ev.pointerId,x:ev.clientX,y:ev.clientY};stage.setPointerCapture(ev.pointerId);
  if(ev.pointerType==='mouse')pickFrom(ev);
 });
 stage.addEventListener('pointermove',ev=>{
  if(!gesture||ev.pointerId!==gesture.id)return;
  const dx=Math.abs(ev.clientX-gesture.x),dy=Math.abs(ev.clientY-gesture.y);
  if(!gesture.active&&dx<5)return;
  if(!gesture.active&&dy>dx)return;
  gesture.active=true;root.classList.add('k6drag');pickFrom(ev);
 });
 stage.addEventListener('pointerup',ev=>{if(gesture&&gesture.id===ev.pointerId)pickFrom(ev);gesture=null;root.classList.remove('k6drag')});
 for(const a of ['pointercancel','lostpointercapture'])stage.addEventListener(a,()=>{gesture=null;root.classList.remove('k6drag')});
 stage.addEventListener('keydown',ev=>{
  if(!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Home','End'].includes(ev.key))return;
  ev.preventDefault();ev.stopPropagation();choose(ev.key==='Home'?0:ev.key==='End'?6:pick+(['ArrowRight','ArrowDown'].includes(ev.key)?1:-1));buttons[pick].focus({preventScroll:true});
 });
 const ro=new ResizeObserver(()=>{if(canvas.clientWidth!==w||canvas.clientHeight!==h)plot(false)});
 ro.observe(canvas);plot(true);
 return {update(opts){data=opts.values;rate=opts.rate;caption=opts.caption;plot(opts.animate)},destroy:()=>ro.disconnect(),get mode(){return bar},get pick(){return pick}};
}
