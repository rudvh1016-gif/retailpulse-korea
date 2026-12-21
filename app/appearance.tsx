'use client';
import {useSyncExternalStore} from 'react';

const labels = {
 ko:['화면 모드','기기 설정','라이트','다크'],
 en:['Appearance','System','Light','Dark'],
 zh:['显示模式','跟随系统','浅色','深色'],
 ja:['画面モード','端末設定','ライト','ダーク'],
};
const modes = ['system','light','dark'] as const;
const icons = [
 'M6 3h12v18H6zM11 18h2',
 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
 'M20.5 14.5a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
];
function subscribe(fn:()=>void){
 const observer=new MutationObserver(fn);
 observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-appearance','data-theme']});
 return ()=>observer.disconnect();
}
export function Appearance({lang}:{lang:keyof typeof labels}){
 const names=labels[lang];
 const active=useSyncExternalStore(subscribe,()=>document.documentElement.dataset.appearance,()=>'light');
 return <section className="kt-appearance" aria-label={names[0]}>
  <strong>{names[0]}</strong>
  <div role="group" aria-label={names[0]}>
   {modes.map((value,i)=><button type="button" key={value} aria-pressed={active===value}
    onClick={()=>window.dispatchEvent(new CustomEvent('kt-appearance',{detail:value}))}>
     <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icons[i]}/></svg>
     {names[i+1]}
   </button>)}
  </div>
 </section>;
}
