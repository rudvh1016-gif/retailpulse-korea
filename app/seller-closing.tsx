'use client';
import { useState, useRef } from 'react';
import { fields, sample, closingText, type Template, type ClosingData } from '../lib/seller-report';
import { parse, setLocal } from '../lib/seller-device';
import { region } from '../lib/seller-shift';
const key = 'koretail-closing-v1';
type Folder = { main: string; items: Template[] };
export function Closing({ data }: { data: ClosingData }) {
  const [folder, folderChange] = useState(() =>
    parse<Folder>(
      key,
      { main: '', items: [] },
      (f) =>
        Array.isArray(f.items) &&
        f.items.every(
          (t) =>
            t &&
            typeof t.name === 'string' &&
            typeof t.body === 'string' &&
            ['일', '주', '월'].includes(t.period) &&
            /^[A-Z]{2}$/.test(t.country),
        ),
    ),
  );
  const [t, change] = useState(folder.items.find((x) => x.id === folder.main) ?? sample('일'));
  const [scope, choose] = useState('전체'),
    [status, say] = useState(''),
    [ack, accept] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const { text, incomplete } = closingText(data, t);
  function set(patch: Partial<Template>) {
    change({ ...t, ...patch });
    say('');
    accept('');
  }
  function store(item: Template, main = false, remove = false) {
    const id = item.id || crypto.randomUUID();
    if (!remove && !item.name.trim()) {
      say('양식 이름을 입력해 주세요.');
      return;
    }
    const items = folder.items.filter((x) => x.id !== id);
    if (!remove) items.push({ ...item, id });
    const next = { main: main ? id : remove && folder.main === id ? '' : folder.main, items };
    if (!setLocal(key, items.length ? JSON.stringify(next) : null)) {
      say('이 기기에 저장하지 못했어요.');
      return;
    }
    folderChange(next);
    change(remove ? sample(t.period) : { ...item, id });
    say(remove ? '삭제했어요.' : '이 기기에 저장했어요.');
  }
  return (
    <details
      className="seller"
      data-testid="closing-editor"
      open={(typeof location !== 'undefined' && location.hash === '#shift-report') || undefined}
    >
      <summary>일·주·월 마감 보고 문구</summary>
      <p>출발 예정편 기준 · 고객 정보, 내부 기밀, 판매 실적은 입력하지 마세요.</p>
      {(['일', '주', '월'] as const).map((p) => (
        <button type="button" key={p} aria-pressed={t.period === p} onClick={() => change(sample(p))}>
          {p} 마감
        </button>
      ))}
      <label>
        집계 기간
        <select value={Number(t.previous)} onChange={(e) => set({ previous: e.target.value === '1' })}>
          <option value="0">선택일 기준 누계</option>
          <option value="1">이전 완료 {t.period}</option>
        </select>
      </label>
      <label>
        저장한 양식
        <select
          value={t.id}
          onChange={(e) => change(folder.items.find((x) => x.id === e.target.value) ?? sample(t.period))}
        >
          <option value="">예시 양식</option>
          {folder.items.map((x) => (
            <option key={x.id} value={x.id}>
              {folder.main === x.id ? '대표 · ' : ''}
              {x.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        양식 이름
        <input autoComplete="off" value={t.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} />
      </label>
      <label>
        목적지
        <select value={t.country} onChange={(e) => set({ country: e.target.value })}>
          {Array.from(
            new Set([
              'JP',
              'CN',
              'VN',
              'TW',
              'US',
              'TH',
              'HK',
              'SG',
              'AU',
              'CA',
              'PH',
              'MY',
              ...(data.all ?? []).flatMap((x) => (x.country ? [x.country] : [])),
            ]),
          ).map((c) => (
            <option key={c} value={c}>
              {region(c)}
            </option>
          ))}
        </select>
      </label>
      <label>
        보고 양식
        <textarea
          autoComplete="off"
          ref={area}
          rows={5}
          value={t.body}
          maxLength={1500}
          onChange={(e) => set({ body: e.target.value })}
        />
      </label>
      <label>
        삽입할 편수의 범위
        <select value={scope} onChange={(e) => choose(e.target.value)}>
          <option>전체</option>
          <option>구역</option>
        </select>
      </label>
      {fields.map((field, i) => (
        <button
          type="button"
          key={field}
          onClick={() => {
            const el = area.current!;
            const mark = '[' + (i >= 4 && i !== 5 ? scope + '·' : '') + field + ']';
            const start = el.selectionStart,
              after = start + mark.length;
            set({ body: t.body.slice(0, start) + mark + t.body.slice(el.selectionEnd) });
            requestAnimationFrame(() => {
              el.focus();
              el.setSelectionRange(after, after);
            });
          }}
        >
          {field}
        </button>
      ))}
      <div>
        <button type="button" onClick={() => change({ ...sample(t.period), name: '', body: '' })}>
          새 양식
        </button>
        <button type="button" onClick={() => store(t)}>
          양식 저장
        </button>
        <button type="button" onClick={() => store(t, true)}>
          대표로 지정
        </button>
        <button type="button" onClick={() => store({ ...t, id: '', name: t.name + ' 복사본' })}>
          복제
        </button>
        {t.id && (
          <>
            <button type="button" onClick={() => store(t)}>
              이름 변경
            </button>
            <button type="button" onClick={() => store(t, false, true)}>
              삭제
            </button>
          </>
        )}
      </div>
      <pre data-testid="closing-text">{text}</pre>
      {incomplete && (
        <label>
          <input type="checkbox" checked={ack === text} onChange={(e) => accept(e.target.checked ? text : '')} />
          미완성 초안임을 확인했어요
        </label>
      )}
      <button
        type="button"
        disabled={incomplete && ack !== text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            say('복사했어요. 이후 자료가 바뀌어도 복사본은 그대로예요.');
          } catch {
            say('위 문구를 직접 선택해 복사해 주세요.');
          }
        }}
      >
        마감 문구 복사
      </button>
      <p role="status">{status}</p>
    </details>
  );
}
