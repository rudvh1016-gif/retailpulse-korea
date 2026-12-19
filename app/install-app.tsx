"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { trackPersonalEvent } from "../lib/personal-analytics";
import {
  detectInstallPlatform,
  installGuide,
  orderedSections,
  type InstallLang,
  type InstallPlatform,
} from "../lib/install-guide";

import { GlanceIcon } from "./glance-icons";
import { labels, SafariPreview, StepIcon } from "./install-preview";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "summary",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex=\"-1\"])",
].join(",");

/**
 * Return the boundary target for a modal Tab press. A `null` result means
 * the browser can perform its normal move between controls in the middle.
 * Keeping the boundary calculation pure makes the wrap behaviour testable
 * without pretending Node has a browser focus model.
 */
export function dialogTabTargetIndex(
  activeIndex: number,
  focusableCount: number,
  backwards: boolean,
): number | null {
  if (focusableCount <= 0) return null;
  if (activeIndex < 0) return backwards ? focusableCount - 1 : 0;
  if (backwards && activeIndex === 0) return focusableCount - 1;
  if (!backwards && activeIndex === focusableCount - 1) return 0;
  return null;
}

/** Standalone means the page is already running as the installed app. */
function runningInstalled(): boolean {
  const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches ?? false;
  // Older iOS versions expose only this flag.
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

/*
 * The browser is an external store, not React state.
 *
 * The server has no user agent and no display mode, so both readings must
 * start from a server snapshot and re-read after hydration; doing that with
 * `useState` + an effect is exactly the cascading render React now warns
 * about. `useSyncExternalStore` is the supported way to read a value that
 * only the client can know.
 */
function subscribeToDisplayMode(onChange: () => void) {
  const media = window.matchMedia("(display-mode: standalone)");
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** The user agent never changes for the life of the document. */
function subscribeToNothing() {
  return () => {};
}

// Android Custom Tabs keep the document's initial navigation entry on SPA transitions.
// Do not store this presentation hint in a user's normal browser preferences.
function inStaffApp() {
  if (navigator.userAgent.includes("KORETAILStaff/")) return true;
  const url = performance.getEntriesByType("navigation")[0]?.name ?? location.href;
  return new URL(url).searchParams.get("source") === "staff-app";
}

function CopyAddress({lang,ios}:{lang:InstallLang;ios:boolean}) {
  const [result,setResult]=useState<"copied"|"manual"|null>(null);
  const address="https://koretaildata.com/"+lang;
  const t=labels[lang];
  const hint=installGuide(lang).sections.find(section=>section.platform==="ios")?.note;
  const copy=async()=>{
    try { await navigator.clipboard.writeText(address);setResult("copied"); }
    catch { setResult("manual"); }
  };
  return <div className="install-external">
    <p>{ios?hint:t.external}</p>
    {result==="manual"?<input readOnly aria-label="KORETAIL URL" value={address} onFocus={e=>e.currentTarget.select()}/>:
      <button type="button" onClick={copy} aria-live="polite">{result==="copied"?t.copied:t.copy}</button>}
  </div>;
}

function InstallSteps({lang,platform,userAgent,onInstall}:{lang:InstallLang;platform:InstallPlatform;userAgent:string;onInstall?:()=>void}) {
  const [selected,select]=useState(platform);
  const [layout,setLayout]=useState(0);
  const guide=installGuide(lang);
  const t=labels[lang];
  const sections=orderedSections(guide,platform,userAgent);
  const inApp=/KAKAOTALK|Instagram|FBAN|FBAV|NAVER\(inapp|Line\/|; wv\)/i.test(userAgent);
  return <>
    <div className="install-devices" role="group" aria-label={guide.title}>
      {(["ios","android","desktop"] as const).map((device,index)=>
        <button type="button" key={device} aria-pressed={device===selected} onClick={()=>{select(device);setLayout(0);}}>{t.devices[index]}</button>)}
    </div>
    <div className="install-scroll" key={selected}>
      {onInstall && selected===platform && <button type="button" className="install-now" onClick={onInstall}>{guide.promptLabel}</button>}
      {inApp && selected!=="desktop" && <CopyAddress lang={lang} ios={selected==="ios"}/>}
      {sections.map(section=><section key={section.key} className="install-section" hidden={section.platform!==selected}>
        <h3>{section.heading}</h3>
        {section.platform==="ios" && selected==="ios" && <SafariPreview lang={lang} layout={layout} setLayout={setLayout}/>}
        <ol>
          {section.steps.map((step,i)=><li key={step.action}>
            <StepIcon browser={section.key} index={i}/>
            <div>{section.platform==="ios" && i===0 && layout>=2
              ? <strong>{t.direct}</strong>
              : <><strong>{step.action}</strong>{step.detail && <span>{step.detail}</span>}</>}</div>
          </li>)}
        </ol>
        {section.note && section.platform!=="ios" && <p>{section.note}</p>}
      </section>)}
      <details className="install-help">
        <summary>{guide.questionsTitle}<GlanceIcon name="down" size={16}/></summary>
        <div className="install-section">
          <h3>{guide.doneTitle}</h3>
          <p>{guide.doneBody}</p>
        </div>
        <div className="install-section">
          <dl>
            {guide.questions.map(item=><div key={item.question}><dt>{item.question}</dt><dd>{item.answer}</dd></div>)}
          </dl>
        </div>
      </details>
    </div>
  </>;
}

// The toolbar moves between the header and the home page. Keep the one-shot
// browser event in the app shell so changing views cannot lose it.
export function useInstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  // Set when the install completes in THIS tab, which stays a browser tab —
  // its display mode does not change, so the event is the only evidence.
  const [justInstalled, setJustInstalled] = useState(false);
  const standalone = useSyncExternalStore(subscribeToDisplayMode, runningInstalled, () => false);
  const installed = standalone || justInstalled;

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    const done = () => { setJustInstalled(true); setDeferred(null); trackPersonalEvent('pwa_installed'); };
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", done);
    };
  }, []);

  return { installed, deferred, setDeferred, setJustInstalled };
}

export function InstallAppButton({ lang, prompt, more = false }: { lang: InstallLang; prompt: ReturnType<typeof useInstallPrompt>; more?: boolean }) {
  const native = useSyncExternalStore(subscribeToNothing, inStaffApp, () => false);
  const guide = installGuide(lang);
  const compactLabel = { ko: '앱 설치', en: 'Install', zh: '安装', ja: '追加' }[lang];
  const [open, setOpen] = useState(false);
  const guideSeen = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const userAgent = useSyncExternalStore(subscribeToNothing, () => navigator.userAgent, () => "");
  const platform = detectInstallPlatform(userAgent,userAgent ? navigator.maxTouchPoints : 0);
  const { installed, deferred, setDeferred, setJustInstalled } = prompt;

  const label = more && lang === "ko" ? guide.title : guide.buttonLabel;

  // Keep the manual guide available in More, including in home-screen mode.
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("appinstalled", close);
    return () => window.removeEventListener("appinstalled", close);
  }, []);

  // The introduction menu links directly to the installation guide in More.
  useEffect(() => {
    const url=new URL(window.location.href);
    if(native || !more || url.searchParams.get("install")!=="1") return;
    const id=requestAnimationFrame(()=>{
      url.searchParams.delete("install");
      window.history.replaceState(window.history.state,"",url);
      // Opening from a link does not grant user activation for an OS prompt.
      setOpen(true);
    });
    return ()=>cancelAnimationFrame(id);
  },[more,native]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger = triggerRef.current;

    dialog.showModal();
    dialog.focus({ preventScroll: true });

    const keepFocusInside = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const activeIndex = focusable.indexOf(document.activeElement as HTMLElement);
      const targetIndex = dialogTabTargetIndex(activeIndex, focusable.length, event.shiftKey);
      if (targetIndex === null) return;
      event.preventDefault();
      focusable[targetIndex].focus();
    };

    document.addEventListener("keydown", keepFocusInside);
    return () => {
      document.removeEventListener("keydown", keepFocusInside);
      dialog.close();
      trigger?.focus({ preventScroll: true });
    };
  }, [open]);

  const pending = useRef(false);
  async function installNow() {
    if (pending.current) return;
    if (!guideSeen.current) {
      guideSeen.current = true;
      trackPersonalEvent('pwa_install_prompt_seen', {language:lang});
    }
    if (!installed && deferred) {
      // Keep the user gesture and consume the browser event just once.
      pending.current=true;
      setDeferred(null);
      try {
        await deferred.prompt();
        if ((await deferred.userChoice).outcome==="accepted") { setJustInstalled(true); setOpen(false); }
        return;
      } catch {
        // An expired prompt can still fall back to this browser's manual steps.
      } finally {
        pending.current=false;
      }
    }
    setOpen(true);
  }

  if (native || (installed && !more)) return null;
  return <>
    <button
      ref={triggerRef}
      type="button"
      className="install-app-button"
      aria-label={more ? undefined : label}
      onClick={installNow}
      aria-haspopup="dialog"
      aria-controls="install-dialog"
      aria-expanded={open}
    >
      {more ? <>
        <span className="install-logo" aria-hidden="true"/>
        <span className="install-copy">
          <strong>{label}</strong>
          <span aria-hidden={!installed}>{installed ? guide.installedTitle : platform === "desktop"
            ? {ko:"컴퓨터에 코리테일 설치",en:"Install KORETAIL on your computer",zh:"将 KORETAIL 安装到电脑",ja:"パソコンに KORETAIL を追加"}[lang]
            : {ko:"홈 화면에 코리테일 추가",en:"Add KORETAIL to your home screen",zh:"将 KORETAIL 添加到主屏幕",ja:"ホーム画面に KORETAIL を追加"}[lang]}</span>
        </span>
        <span className="install-action" aria-hidden="true"><GlanceIcon name={installed ? "right" : "download"} size={21}/></span>
      </> : <>
        <span className="install-app-label">{guide.buttonLabel}</span>
        <span className="install-app-compact-label" aria-hidden="true">{compactLabel}</span>
      </>}
    </button>
    {open && <dialog
      ref={dialogRef}
      id="install-dialog"
      className="install-modal"
      aria-modal="true"
      aria-labelledby="install-title"
      aria-describedby="install-description"
      onCancel={()=>setOpen(false)}
      onClick={event=>{if(event.target===event.currentTarget)setOpen(false);}}
    >
      <div className="install-sheet">
        <div className="install-heading">
          <span className="install-logo" aria-hidden="true"/>
          <div>
            <h2 data-heading="section" id="install-title"><span className="heading-marker" aria-hidden="true"/>{guide.title}</h2>
            <p id="install-description">{guide.intro}</p>
          </div>
          <button type="button" className="install-close" aria-label={guide.closeLabel} onClick={()=>setOpen(false)}>
            <GlanceIcon name="close" size={22}/>
          </button>
        </div>
        <InstallSteps lang={lang} platform={platform} userAgent={userAgent} onInstall={!installed && deferred ? installNow : undefined}/>
      </div>
    </dialog>}
  </>;
}
