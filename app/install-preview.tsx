import { useEffect, useState } from "react";
import type { InstallLang, InstallSectionKey } from "../lib/install-guide";

export const labels = {
  ko: { devices:["아이폰","갤럭시","PC"], layouts:["세 줄","점 세 개","하단","상단"], bar:"사파리 주소창 모양", share:"공유", direct:"화면 아래 공유 버튼을 바로 누르세요", home:"홈 화면에 추가", web:"웹 앱으로 열기", add:"추가", play:"순서 보기", stop:"정지", copy:"주소 복사", copied:"주소 복사 완료", external:"주소를 복사해 크롬이나 삼성 인터넷에서 열어 주세요", example:"화면 예시" },
  en: { devices:["iPhone","Android","PC"], layouts:["Lines","Dots","Bottom","Top"], bar:"Safari toolbar", share:"Share", direct:"Tap Share at the bottom of the screen.", home:"Add to Home Screen", web:"Open as Web App", add:"Add", play:"Show steps", stop:"Stop", copy:"Copy link", copied:"Copied", external:"Copy the link and open in Chrome or Samsung Internet.", example:"Example" },
  zh: { devices:["iPhone","安卓","电脑"], layouts:["菜单","三个点","底部","顶部"], bar:"Safari 地址栏", share:"共享", direct:"轻点屏幕下方的共享按钮。", home:"添加到主屏幕", web:"作为网页 App 打开", add:"添加", play:"查看步骤", stop:"停止", copy:"复制网址", copied:"已复制", external:"复制网址并在 Chrome 或三星浏览器中打开。", example:"示例" },
  ja: { devices:["iPhone","Android","PC"], layouts:["メニュー","点三つ","下部","上部"], bar:"Safari の表示", share:"共有", direct:"画面下の共有をタップします。", home:"ホーム画面に追加", web:"Web アプリとして開く", add:"追加", play:"手順を見る", stop:"停止", copy:"コピー", copied:"コピー済み", external:"リンクをコピーし Chrome または Samsung Internet で開いてください。", example:"表示例" },
};

const icons = {
  share:"M5 10H3v11h18V10h-2M12 15V2m-5 5 5-5 5 5",
  home:"M20 10V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5m7-8v10m-5-5h10",
  check:"M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M7 12l3.5 3.5 6.5-8",
  lines:"M3 5h18M3 12h14M3 19h10", menu:"M3 5h18M3 12h18M3 19h18",
  dots:"M5 12h.1m7 0h.1m7 0h.1", more:"M12 5v.1m0 7v.1m0 7v.1",
  back:"m15 5-7 7 7 7", next:"m9 5 7 7-7 7",
  tabs:"M8 3h13v13H8zM3 8v13h13", refresh:"M20 9a8 8 0 1 0 0 7M20 3v6h-6",
  book:"M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14",
};
function Icon({name}:{name:keyof typeof icons}) {
  return <svg width="19" height="19" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={name==='more'||name==='dots'?4:2} strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true"><path d={icons[name]}/></svg>;
}

export function StepIcon({index,browser}:{index:number;browser:InstallSectionKey}) {
  return <span className="install-step-icon"><Icon name={index===0?(browser==="ios-safari"?"share":browser==="android-samsung"?"menu":"more"):index===1?"home":"check"}/></span>;
}

// Illustrate the browser chrome. The site cannot read the Safari toolbar setting
// or open its Add to Home Screen action on the user's behalf.
export function SafariPreview({lang,layout,setLayout}:{lang:InstallLang;layout:number;setLayout:(n:number)=>void}) {
  const t=labels[lang];
  const [frame,setFrame]=useState<number|null>(null);
  useEffect(()=>{
    if(frame===null)return;
    const timer=window.setTimeout(()=>setFrame(frame===3?null:frame+1),1850);
    return ()=>window.clearTimeout(timer);
  },[frame]);
  const expanded=layout>=2;
  const address=<span className="install-address">
    <span className={layout===0?"install-highlight":""}><Icon name="lines"/></span>
    koretaildata.com<Icon name="refresh"/>
  </span>;
  return <div className="install-preview">
    <div className="install-layouts" role="group" aria-label={t.bar}>
      {t.layouts.map((name,i)=><button type="button" key={name} aria-pressed={layout===i} onClick={()=>{setLayout(i);setFrame(null);}}>{name}</button>)}
    </div>
    <div className="install-demo" key={frame??'still'} aria-hidden="true">
      {!frame ? <div className="install-browser" data-layout={layout}>
        {expanded && address}
        <div className="install-bar"><Icon name="back"/>
          {expanded?<><Icon name="next"/><span className="install-highlight"><Icon name="share"/></span><Icon name="book"/></>:address}
          {layout===1?<span className="install-highlight"><Icon name="dots"/></span>:<Icon name="tabs"/>}
        </div>
      </div> : <div className="install-sample">
        {frame===1?<><Icon name="share"/>{t.share}</>:frame===2?<><Icon name="home"/>{t.home}</>:<>{t.web}<i/>{t.add}</>}
      </div>}
    </div>
    <div className="install-caption">
      <span>{t.example} · {t.layouts[layout]+' · '+t.share}</span>
      <button type="button" aria-pressed={frame!==null} onClick={()=>setFrame(frame===null?0:null)}>{frame===null?t.play:t.stop}</button>
    </div>
  </div>;
}
