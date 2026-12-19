'use client';

import { useLayoutEffect, useId, useRef, useState } from 'react';
import {animateChoice} from './use-choice-motion';
import styles from './copy-confirmation.module.css';
import type { Lang } from './retailpulse-data';
import { shareCopy, shareText, shareLine, type ShareDocument } from '../lib/prep-share';
import {useShiftWriter} from './shift-writer';
import type {ReportFacts} from '../lib/report-writer';
import { handoffDocument, teamNotes, type QuickFacts, type QuickSelection } from '../lib/shift-handoff';
import { QuickEditor, previewLabel } from './quick-handoff';
import { wrapText } from '../lib/share-wrap';
import { trackPersonalEvent } from '../lib/personal-analytics';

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
  if (document.fonts?.ready) await document.fonts.ready;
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

export function PrepShare({ lang, doc, handoff, facts, fileName, analytics = {}, compact = false, shift = false }: { facts?:ReportFacts; handoff?:QuickFacts; shift?: boolean; lang: Lang; doc: ShareDocument; fileName: string; analytics?: Record<string, string>; compact?: boolean }) {
  const id = useId();
  const section = useRef<HTMLDivElement>(null);
  const [detailed,setDetailed]=useState(false);
  const [edited,setSelection]=useState<QuickSelection|null>(null);
  const selection:QuickSelection=edited??{
    fields:[...(handoff?.window?['window' as const]:handoff?.volume?['volume' as const]:[]),...(handoff?.destinations.length?['destinations' as const]:[])],tasks:[],memo:'',
  };
  const {picker,editor,report}=useShiftWriter(facts);
  const short=handoff&&!report&&!detailed?handoffDocument(handoff,selection,lang):null;
  const empty=short?.lines.length===0;
  let selected=report??short??doc;
  if(handoff&&detailed&&!report){
    const lines=[...doc.lines];
    const source=lines.findIndex(line=>line.paragraph);
    lines.splice(source<0?lines.length:source,0,...teamNotes(selection,lang));
    // Keep operator-entered notes above the source and link in detailed messages too.
    selected={...doc,lines};
  }
  const [detailChoice,warning,previewTitle]={
    ko:['근무시간과 업종을 포함한 상세 문구로 공유','상세 문구에는 근무시간과 업종이 포함돼요','상세 문구 미리보기'],
    en:['Include shift hours and business type','The detailed message includes your shift settings.','Detailed preview'],
    ja:['勤務時間と業種を含めて共有','詳細には勤務条件が含まれます。','詳細を確認'],
    zh:['分享包含工作时间和行业的详细内容','详细内容包含你的工作设置。','预览详细内容'],
  }[lang];
  const text = shareText(selected);
  const [documentText,setDocumentText]=useState(text);
  const [status, setStatus] = useState<ShareStatus>('idle');
  const [fallback, setFallback] = useState(false);
  const confirmation=useRef<SVGSVGElement>(null),stopConfirmation=useRef<()=>void>(()=>{}),copyAttempt=useRef(0);
  // Invalidate pending copies before paint when their document is replaced.
  useLayoutEffect(()=>()=>{copyAttempt.current++;stopConfirmation.current();},[text]);
  if(documentText!==text){setDocumentText(text);setStatus('idle');setFallback(false);}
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
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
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
      <QuickEditor lang={lang} facts={handoff} value={selection} change={setSelection} detailed={detailed} empty={empty}/>
      <label><input type="checkbox" name="detailed-share" checked={detailed} onChange={event=>setDetailed(event.target.checked)}/>{detailChoice}</label>
      {detailed&&<p role="status">{warning}</p>}
      {!empty&&<><strong className="quick-preview-title">{previewLabel(lang)}</strong><pre data-testid="handoff-preview" className="prep-share-preview"><ShiftPreview doc={selected}/></pre></>}
    </div>}
    <div className="prep-share-actions">
      <button type="button" className={styles.button} disabled={empty} onClick={copy}>{shareCopy.copy[lang]}<svg ref={confirmation} className={styles.check} data-copied={status==='copied'} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="1.5"/></svg></button>
      <button type="button" disabled={empty} onClick={image}>{shareCopy.image[lang]}</button>
      {canShare && <button type="button" disabled={empty} onClick={share}>{shareCopy.share[lang]}</button>}
    </div>
    <p className="prep-note" role="status" aria-live="polite" data-testid="share-status" data-status={status}>{status === 'idle' ? '' : shareCopy[status][lang]}</p>
    {fallback && <label className="prep-share-fallback">{shareCopy.selectable[lang]}
      <textarea readOnly value={text} rows={12} onFocus={(event) => event.currentTarget.select()} data-testid="share-fallback"/>
    </label>}
    {!report&&!detailed&&<details className="prep-evidence"><summary>{handoff?previewTitle:shareCopy.preview[lang]}</summary><pre className="prep-share-preview" data-testid="share-preview">{handoff?<ShiftPreview doc={doc}/>:shareText(doc)}</pre></details>}
  </div>;
}
