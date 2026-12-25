'use client';

import { useLayoutEffect, useId, useRef, useState } from 'react';
import {animateChoice} from './use-choice-motion';
import styles from './copy-confirmation.module.css';
import type { Lang } from './retailpulse-data';
import { shareCopy, shareText, shareLine, type ShareDocument } from '../lib/prep-share';
import {useShiftWriter} from './shift-writer';
import type {ReportFacts} from '../lib/report-writer';
import { handoffTasks } from '../lib/shift-handoff';
import { wrapText } from '../lib/share-wrap';
import { isKoretailIPhone, trackPersonalEvent } from '../lib/personal-analytics';

type ShareStatus = 'idle' | 'copied' | 'copyFailed' | 'imageReady' | 'imageFailed' | 'shareChosen' | 'shareCancelled' | 'shareFailed';

function ShiftPreview({doc}:{doc:ShareDocument}){
  return <><strong>[{doc.title}]</strong>{doc.lines.map((line,index)=>
    <span key={index} className={'preview-'+line.kind}>{'\n'}{line.url
      ?<>{line.paragraph?'\n':''}<a href={line.url}>{line.text}</a></>
      :line.timestamp?<span className="preview-time">{line.text}</span>:shareLine(line)}</span>)}</>;
}

const IMAGE_WIDTH = 1080;
const PAD = 72;

/**
 * Draws the share document on a white page and returns a PNG. It uses the
 * page's own font stack after the fonts have loaded, so the image carries
 * the same glyphs as the screen, and it makes no network request.
 */
export async function renderShareImage(doc: ShareDocument, fontFamily: string): Promise<Blob> {
  if (document.fonts?.status==='loading') await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,800))]);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas_unavailable');
  const styles = {
    title: { font: `600 46px ${fontFamily}`, color: '#111111', lead: 60 },
    heading: { font: `600 30px ${fontFamily}`, color: '#111111', lead: 44 },
    text: { font: `400 30px ${fontFamily}`, color: '#111111', lead: 44 },
    item: { font: `400 28px ${fontFamily}`, color: '#111111', lead: 42 },
    note: { font: `400 22px ${fontFamily}`, color: '#666666', lead: 34 },
  } as const;
  const maxWidth = IMAGE_WIDTH - PAD * 2;
  const laid: Array<{ style: keyof typeof styles; text: string; y: number; rule?: boolean }> = [];
  let y = PAD;
  const place = (style: keyof typeof styles, text: string, before = 0) => {
    context.font = styles[style].font;
    y += before;
    for (const piece of wrapText(text, maxWidth, (value) => context.measureText(value).width)) { y += styles[style].lead; laid.push({ style, text: piece, y }); }
  };
  place('title', doc.title);
  for (const line of doc.lines) {
    if(line.paragraph)y+=26;
    if (line.kind === 'heading') { y += 18; laid.push({ style: 'heading', text: '', y: y + 4, rule: true }); place('heading', line.text, 12); }
    else if (line.kind === 'note') place('note', line.text, 6);
    else place(line.kind, line.text);
    if(line.url)place('note',line.url);
  }
  canvas.width = IMAGE_WIDTH;
  // Do not export a cropped report.
  if(y + PAD > 8000)throw new Error('image_too_tall');
  canvas.height = y + PAD;
  const draw = canvas.getContext('2d');
  if (!draw) throw new Error('canvas_unavailable');
  draw.fillStyle = '#FFFFFF';
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.textBaseline = 'alphabetic';
  for (const item of laid) {
    if (item.rule) { draw.fillStyle = '#e5e5e5'; draw.fillRect(PAD, item.y, maxWidth, 2); continue; }
    draw.font = styles[item.style].font;
    draw.fillStyle = styles[item.style].color;
    draw.fillText(item.text, PAD, item.y - 10);
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('image_encode_failed'))), 'image/png'));
}

// A visible image gives mobile browsers a save path even when download clicks are ignored.
function ImagePreview({file,lang,mobile}:{file:File;lang:Lang;mobile:boolean}){
  const [src,setSrc]=useState('');
  const [failed,setFailed]=useState(false);
  const panel=useRef<HTMLDetailsElement>(null);
  const download=useRef<HTMLAnchorElement>(null);
  useLayoutEffect(()=>{
    // Keep the long-press preview. WKDownload needs a same-origin blob link.
    if(!src||!download.current||!isKoretailIPhone())return;
    const url=URL.createObjectURL(file);
    download.current.href=url;
    return ()=>URL.revokeObjectURL(url);
  },[file,src]);
  useLayoutEffect(()=>{
    const reader=new FileReader();
    reader.onload=()=>setSrc(String(reader.result));
    reader.onerror=()=>setFailed(true);
    reader.readAsDataURL(file);
    return ()=>reader.abort();
  },[file]);
  useLayoutEffect(()=>{if(src&&mobile)panel.current?.scrollIntoView({block:'center'});},[src,mobile]);
  const files=[file];
  const send=async()=>{
    try{setFailed(false);await navigator.share({files});}
    catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))setFailed(true);}
  };
  return <details ref={panel} className={styles.png} open={mobile}>
    <summary>{shareCopy.openImage[lang]}</summary>
    <p>{shareCopy.saveHint[lang]}</p>
    {/* Local PNG for native long-press saving, never sent to an image server. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {src&&<img src={src} alt={shareCopy.openImage[lang]}/>}
    <div>{src&&<a ref={download} download={file.name} href={src}>{shareCopy.download[lang]}</a>}
    {typeof navigator.share==="function"&&navigator.canShare?.({files})&&<button type="button" onClick={send}>{shareCopy.sendImage[lang]}</button>}</div>
    {failed&&<p role="alert">{src?shareCopy.saveHint[lang]:shareCopy.imageFailed[lang]}</p>}
  </details>;
}

export function PrepShare({ lang, doc, handoff, overview=[], quickRoutes=[], facts, fileName, analytics = {}, compact = false, shift = false }: { overview?:ShareDocument['lines']; quickRoutes?:ShareDocument['lines']; facts?:ReportFacts; handoff?:ShareDocument; shift?: boolean; lang: Lang; doc: ShareDocument; fileName: string; analytics?: Record<string, string>; compact?: boolean }) {
  const id = useId();
  const section = useRef<HTMLDivElement>(null);
  const [detailed,setDetailed]=useState(false);
  const [task,setTask]=useState(0);
  const [showRoutes,setShowRoutes]=useState(true);
  const [showPeak,setShowPeak]=useState(true);
  const [memo,setMemo]=useState('');
  const short=handoff&&lang==='ko'?{...handoff,lines:handoff.lines.flatMap(line=>{
    if(line.text!==handoffTasks[0])return [line];
    return [
      ...(task<0?[]:[{...line,text:handoffTasks[task]??handoffTasks[0]}]),
      ...(task===0?[{kind:'item' as const,text:'변경된 편은 편명과 출발 시각, 이전 탑승구와 새 탑승구를 남겨 주세요.'}]:[]),
      ...(memo.trim()?[{kind:'text' as const,text:'특이사항 · '+memo.trim()}]:[]),
      ...overview,...(facts?.warning??[]),
      ...(showPeak&&facts?facts.groups.peak:[]),
      ...(showRoutes?quickRoutes:[]),
    ];
  })}:handoff;
  const {picker,editor,report}=useShiftWriter(facts);
  const selected=report??(short&&!detailed?short:doc);
  const [detailChoice,warning,previewTitle]={
    ko:['근무시간과 업종을 포함한 상세 문구로 공유','아래 상세 문구에 내 근무 조건이 포함됩니다.','상세 문구 미리보기'],
    en:['Include shift hours and business type','The detailed message includes your shift settings.','Detailed preview'],
    ja:['勤務時間と業種を含めて共有','詳細には勤務条件が含まれます。','詳細を確認'],
    zh:['分享包含工作时间和行业的详细内容','详细内容包含你的工作设置。','预览详细内容'],
  }[lang];
  const text = shareText(selected);
  const [png,setPng]=useState<{file:File;mobile:boolean}|null>(null);
  const [documentText,setDocumentText]=useState(text);
  const [status, setStatus] = useState<ShareStatus>('idle');
  const [fallback, setFallback] = useState(false);
  const confirmation=useRef<SVGSVGElement>(null),stopConfirmation=useRef<()=>void>(()=>{}),copyAttempt=useRef(0);
  // Invalidate pending copies before paint when their document is replaced.
  useLayoutEffect(()=>()=>{copyAttempt.current++;stopConfirmation.current();},[text]);
  if(documentText!==text){setDocumentText(text);setPng(null);setStatus('idle');setFallback(false);}
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const copy = async () => {
    const attempt=++copyAttempt.current;stopConfirmation.current();setStatus('idle');
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard_unavailable');
      await navigator.clipboard.writeText(text);
      if(attempt!==copyAttempt.current)return;
      setStatus('copied');
      if(confirmation.current)stopConfirmation.current=animateChoice(confirmation.current,[{opacity:0,transform:'scale(.8)'},{opacity:1,transform:'scale(1)'}],180);
      if (shift) trackPersonalEvent('shift_copied', {language:lang});
      else trackPersonalEvent('business_prep_copied', analytics);
    } catch {
      if(attempt!==copyAttempt.current)return;
      setStatus('copyFailed');
      setFallback(true);
    }
  };
  const image = async () => {
    const attempt=++copyAttempt.current;
    try {
      const family = getComputedStyle(section.current ?? document.body).fontFamily || 'sans-serif';
      const blob = await renderShareImage(selected, family);
      if(attempt!==copyAttempt.current)return;
      const file=new File([blob],fileName,{type:'image/png'});
      const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)||navigator.maxTouchPoints>1||matchMedia('(display-mode: standalone)').matches;
      setPng({file,mobile});
      if(!mobile){
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      try{link.click();}finally{link.remove();window.setTimeout(() => URL.revokeObjectURL(url), 30_000);}
      }
      setStatus('imageReady');
      if (shift) trackPersonalEvent('shift_image_created', {language:lang});
      else trackPersonalEvent('business_prep_image_created', analytics);
    } catch {
      if(attempt!==copyAttempt.current)return;
      setStatus('imageFailed');
      setFallback(true);
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: selected.title, text });
      setStatus('shareChosen');
      if (shift) trackPersonalEvent('shift_share_target_chosen', {language:lang});
      else trackPersonalEvent('business_prep_share_target_chosen', analytics);
    } catch (error) {
      const cancelled=error instanceof DOMException && error.name === 'AbortError';
      setStatus(cancelled ? 'shareCancelled' : 'shareFailed');
      if (shift) trackPersonalEvent(cancelled?'shift_share_cancelled':'shift_share_failed',{language:lang});
    }
  };

  return <div className="prep-block prep-share" ref={section} data-testid="prep-share" aria-labelledby={`${id}-title`}>
    <h3 data-heading={compact ? undefined : 'subsection'} id={`${id}-title`}><span className="heading-marker" aria-hidden="true"/>{shareCopy.title[lang]}</h3>
    {picker}
    {report&&<div className="writer-layout">{editor}<section className="writer-result" aria-label="공유할 내용">
      <strong>공유 미리보기</strong>
      <pre data-testid="report-preview"><ShiftPreview doc={selected}/></pre>
      <p className="writer-help">선택한 자료와 작성한 내용이 함께 공유돼요</p>
    </section></div>}
    {handoff&&!report&&<div className="shift-handoff">
      {!detailed&&lang==='ko'&&<><label className="shift-task">바로 확인할 일
       <select name="handoff-task" autoComplete="off" value={task} onChange={e=>setTask(Number(e.target.value))}>
        {['탑승구 변경 확인','포장재 확인','진열대 확인','대체 상품 확인','결제 대기 확인','예약품 인도 확인','행사 조건 확인'].map((label,i)=><option key={label} value={i}>{label}</option>)}
        <option value="-1">안내 문구 제외</option>
       </select>
      </label>
      <div className="shift-quick-options">
        {!!quickRoutes.length&&<label><input type="checkbox" checked={showRoutes} onChange={e=>setShowRoutes(e.target.checked)}/>주요 목적지</label>}
        {!!facts?.groups.peak.length&&<label><input type="checkbox" checked={showPeak} onChange={e=>setShowPeak(e.target.checked)}/>출발편 최다 시간</label>}
      </div>
      <textarea className="shift-quick-memo" aria-label="간단 전달 특이사항" rows={2} maxLength={140} autoComplete="off" placeholder="특이사항 입력 · 예) 예약품 인도 전 수량을 확인해 주세요." value={memo} onChange={e=>setMemo(e.target.value)}/>
      <p className="writer-help">고객 정보는 적지 마세요. 메모는 간단 전달에만 포함됩니다.</p>
      </>}
      <label><input type="checkbox" name="detailed-share" checked={detailed} onChange={event=>setDetailed(event.target.checked)}/>{detailChoice}</label>
      {detailed?<p role="status">{warning}</p>:<pre data-testid="handoff-preview" className="prep-share-preview"><ShiftPreview doc={selected}/></pre>}
    </div>}
    <div className="prep-share-actions">
      <button type="button" className={styles.button} onClick={copy}>{shareCopy.copy[lang]}<svg ref={confirmation} className={styles.check} data-copied={status==='copied'} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg></button>
      <button type="button" onClick={image}>{shareCopy.image[lang]}</button>
      {canShare && <button type="button" onClick={share}>{shareCopy.share[lang]}</button>}
    </div>
    <p className="prep-note" role="status" aria-live="polite" data-testid="share-status" data-status={status}>{status === 'idle' ? '' : shareCopy[status][lang]}</p>
    {png&&<ImagePreview key={png.file.lastModified} {...png} lang={lang}/>}
    {fallback && <label className="prep-share-fallback">{shareCopy.selectable[lang]}
      <textarea readOnly value={text} rows={12} onFocus={(event) => event.currentTarget.select()} data-testid="share-fallback"/>
    </label>}
    {!report&&<details className="prep-evidence" key={String(detailed)} open={detailed||undefined}><summary>{handoff?previewTitle:shareCopy.preview[lang]}</summary><pre className="prep-share-preview" data-testid="share-preview">{handoff?<ShiftPreview doc={doc}/>:shareText(doc)}</pre></details>}
  </div>;
}
