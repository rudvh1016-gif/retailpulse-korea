'use client';
import { useState, useRef, useEffect } from 'react';
import { category, nameOf, listed, pending, repeated, type Book, type Task } from '../lib/seller-device';
import { clock, hourBands, interval, rankWindows, type Span, type Point } from '../lib/seller-shift';
type Props = { book: Book; day: string; update: (book: Book) => void };
export function Tasks({ book, day, update, closing }: { closing: boolean } & Props) {
  const [edit, setEdit] = useState<Task | null>(null),
    [notice, say] = useState('');
  const tasks = pending(book, day),
    list = listed(book);
  const chosen = tasks.map((t) => t.id);
  function change(t: Task, remove = false) {
    const tasks = book.tasks.filter((x) => x.id !== t.id);
    const index = book.tasks.findIndex((x) => x.id === t.id && x.chosen === t.chosen);
    if (!remove) tasks.splice(index < 0 ? tasks.length : index, 0, t);
    const drop = remove || t.hidden || !t.chosen || t.done === day;
    update({
      ...book,
      tasks,
      entries: book.entries.map((x) => ({ ...x, tasks: drop ? x.tasks.filter((i) => i !== t.id) : x.tasks })),
      plan: drop && book.plan?.task === t.id ? undefined : book.plan,
    });
    say(remove ? '목록에서 지웠어요.' : '');
  }
  function toggle(t: Task) {
    const take = !chosen.includes(t.id);
    if (take && chosen.length >= 3) {
      say('업무는 세 개까지 고를 수 있어요.');
      return;
    }
    change({ ...t, chosen: take ? day : undefined, done: undefined });
  }
  const field = useRef<HTMLInputElement>(null);
  const editingId = edit?.id;
  useEffect(() => {
    if (editingId !== undefined) field.current?.focus();
  }, [editingId]);
  return (
    <div className="seller" data-testid="seller-tasks">
      {tasks.length > 0 && (
        <>
          <h3>{closing ? '다음 근무에 챙길 일' : '오늘 챙길 일'}</h3>
          {tasks.map((t) => (
            <div className="seller-line" key={t.id}>
              <span>
                {t.name} · {t.minutes}분
              </span>
              <button type="button" onClick={() => change({ ...t, done: day }, t.repeat === 'once')}>
                완료
              </button>
            </div>
          ))}
        </>
      )}
      <details>
        <summary>내 업무 설정</summary>
        <p>최대 3개 · 선택한 순서대로 표시해요. 고객이나 매장 정보는 입력하지 마세요.</p>
        <button
          type="button"
          onClick={() => {
            setEdit({ id: '', name: '', minutes: 15, repeat: 'once' });
            say('');
          }}
        >
          ＋ 직접 입력
        </button>
        {edit && (
          <div className="seller-edit">
            <label>
              업무 이름
              <input
                ref={field}
                autoComplete="off"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            <label>
              예상 시간(분)
              <input
                type="number"
                min={1}
                max={240}
                value={edit.minutes || ''}
                onChange={(e) => setEdit({ ...edit, minutes: Number(e.target.value) })}
              />
            </label>
            <label>
              반복
              <select
                value={edit.repeat}
                onChange={(e) => setEdit({ ...edit, repeat: e.target.value as Task['repeat'] })}
              >
                <option value="once">이번만</option>
                <option value="favorite">자주 쓰는 목록에 저장</option>
                <option value="every">해당 조건 근무마다</option>
              </select>
            </label>
            <button
              type="button"
              className="shift-primary"
              onClick={() => {
                const name = nameOf(edit.name);
                if (!name || !Number.isSafeInteger(edit.minutes) || edit.minutes < 1 || edit.minutes > 240) {
                  say('이름 1~40자, 시간 1~240분을 입력해 주세요.');
                  return;
                }
                if (
                  [...book.tasks, ...list].some((t) => t.id !== edit.id && category(t.name) === category(name))
                ) {
                  say('같은 업무가 있어요. 숨긴 목록도 확인해 주세요.');
                  return;
                }
                const item = { ...edit, id: edit.id || crypto.randomUUID(), name };
                if (item.repeat !== 'favorite' && !chosen.includes(item.id) && chosen.length >= 3) {
                  say('업무는 세 개까지 고를 수 있어요.');
                  return;
                }
                if (item.repeat !== 'favorite' && !chosen.includes(item.id)) toggle(item);
                else change(item);
                setEdit(null);
              }}
            >
              {edit.repeat === 'favorite' ? '목록에 저장' : '저장하고 선택'}
            </button>
            <button type="button" onClick={() => setEdit(null)}>
              취소
            </button>
          </div>
        )}
        <p role="status">{notice}</p>
        {list.map((t) => (
          <div className="seller-line" key={t.id}>
            <label>
              <input type="checkbox" checked={chosen.includes(t.id)} onChange={() => toggle(t)} />
              {t.name} · {t.minutes}분
            </label>
            <button type="button" onClick={() => setEdit(t)}>
              수정
            </button>
            <button type="button" onClick={() => change({ ...t, hidden: true, chosen: undefined })}>
              숨기기
            </button>
            {book.tasks.includes(t) && (
              <button type="button" onClick={() => change(t, true)}>
                삭제
              </button>
            )}
          </div>
        ))}
        {book.tasks
          .filter((x) => x.hidden)
          .map((t) => (
            <div className="seller-line" key={t.id}>
              {t.name}
              <button type="button" onClick={() => change({ ...t, hidden: false })}>
                다시 표시
              </button>
              <button type="button" onClick={() => change(t, true)}>
                삭제
              </button>
            </div>
          ))}
        <button
          type="button"
          onClick={() =>
            update({
              ...book,
              tasks: book.tasks.map((t) => ({ ...t, chosen: undefined })),
              entries: book.entries.map((x) => ({ ...x, tasks: [] })),
              plan: undefined,
            })
          }
        >
          업무 선택 안 함
        </button>
        <p>미완료 업무는 다음 출근부터 같은 조건의 브리핑에서 보여드려요.</p>
      </details>
    </div>
  );
}
type Times = { start: number; end: number; now: number };
export function Recall({ book, day, update, start, end, now, temporary }: Props & Times & { temporary: boolean }) {
  const [editing, edit] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [other, setOther] = useState({ start, end: Math.min(start + 60, end) });
  const record = book.entries.find((x) => x.day === day);
  const target = editing ?? day;
  const until = target === day ? Math.min(now, end) : end;
  const slots = hourBands([], start, until);
  function save(span: Span | null) {
    const entry = {
      day: target,
      span,
      compare: book.consent && !book.entries.some((x) => x.day === target && !x.compare),
      tasks: pending(book, target).map((t) => t.id),
    };
    update({ ...book, entries: [entry, ...book.entries.filter((x) => x.day !== target)] });
    edit(null);
    setCustom(false);
  }
  function remove(date: string) {
    update({ ...book, entries: book.entries.filter((x) => x.day !== date), skip: date === day ? day : book.skip });
    edit(null);
  }
  return (
    <div className="seller" data-testid="seller-recall">
      {record && (
        <p>
          오늘 기록 · {record.span ? interval(record.span) : '기억 안 남'}{' '}
          <button type="button" onClick={() => edit(day)}>
            수정
          </button>
          <button type="button" onClick={() => remove(day)}>
            삭제
          </button>
        </p>
      )}
      {(editing || (!record && now >= end - 30 && now < 1440 && book.skip !== day)) && (
        <>
          <h3>{target === day ? '오늘' : target} 응대가 가장 많이 겹친 시간은 언제였나요?</h3>
          <p>
            {temporary
              ? '이번 화면에서만 유지돼요.'
              : '시간을 고르면 이 기기에만 저장하고 다음 근무에 보여드려요.'}{' '}
            직원 평가나 다른 매장 통계에 사용하지 않아요.
          </p>
          {slots.map((s) => (
            <button type="button" key={s.start} onClick={() => save({ start: s.start, end: s.end })}>
              {interval(s)}
            </button>
          ))}
          <button type="button" onClick={() => setCustom(!custom)}>
            다른 시간
          </button>
          {custom && (
            <div>
              {(['start', 'end'] as const).map((key) => (
                <label key={key}>
                  {key === 'start' ? '시작' : '종료'}
                  <input
                    type="time"
                    value={clock(other[key])}
                    onChange={(e) => setOther({ ...other, [key]: e.target.valueAsNumber / 60000 })}
                  />
                </label>
              ))}
              <button
                type="button"
                disabled={!(other.start >= start && other.start < other.end && other.end <= until)}
                onClick={() => save(other)}
              >
                {temporary ? '이번만 선택' : '이 기기에 저장'}
              </button>
            </div>
          )}
          <button type="button" onClick={() => save(null)}>
            기억 안 남
          </button>
          <button
            type="button"
            onClick={() => {
              if (!editing) update({ ...book, skip: day });
              edit(null);
            }}
          >
            건너뛰기
          </button>
        </>
      )}
      {!temporary && (
        <details
          id="shift-records"
          open={(typeof location !== 'undefined' && location.hash === '#shift-records') || undefined}
        >
          <summary>이 기기의 근무 기록</summary>
          <p>
            같은 근무 조건에서 90일 이내 최대 60건 · 다른 기기와 동기화하지 않아요. 사이트 데이터 삭제나 비공개 창
            종료 시 사라질 수 있어요.
          </p>
          <label>
            <input
              type="checkbox"
              checked={book.consent}
              onChange={(e) =>
                update({
                  ...book,
                  consent: e.target.checked,
                  entries: book.entries.map((r) => ({ ...r, compare: false })),
                })
              }
            />
            이후 새 기록을 반복 시간 비교에 사용
          </label>
          {book.entries.map((r) => (
            <div className="seller-line" key={r.day}>
              {r.day} · {r.span ? interval(r.span) : '기억 안 남'}
              <button type="button" onClick={() => edit(r.day)}>
                변경
              </button>
              <button type="button" onClick={() => remove(r.day)}>
                삭제
              </button>
            </div>
          ))}
          {book.entries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                update({ ...book, entries: [], skip: day, consent: false });
                edit(null);
              }}
            >
              이 조건 기록 전체 삭제
            </button>
          )}
        </details>
      )}
    </div>
  );
}
export function Planner({
  book,
  day,
  update,
  start,
  end,
  now,
  rows,
  forecasts,
  source,
  forecastTime,
}: Props &
  Times & { rows: Point[] | null; forecasts: Map<number, number>; source: string; forecastTime: string }) {
  const list = listed(book),
    saved = book.plan?.day === day ? book.plan : null;
  const dialog = useRef<HTMLDialogElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const [mobile, setMobile] = useState(false),
    [open, setOpen] = useState(false),
    [task, setTask] = useState(saved?.task ?? ''),
    [duration, setDuration] = useState(saved ? saved.end - saved.start : 0);
  const [use, setUse] = useState(false);
  const item = list.find((t) => t.id === task);
  const past = book.entries.filter((e) => e.day < day && e.span);
  const pattern = book.consent ? repeated(past) : null;
  const from = Math.max(now, start);
  const ranked =
    rows && item ? rankWindows(rows, from, end, duration, forecasts, use && pattern ? [pattern.span] : []) : [];
  function close() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus();
  }
  const panel = (
    <>
      <h3>업무 시간 찾기</h3>
      <label>
        할 일
        <select
          value={item?.id ?? ''}
          onChange={(e) => {
            setTask(e.target.value);
            setDuration(list.find((t) => t.id === e.target.value)?.minutes ?? 0);
          }}
        >
          <option value="">업무 선택</option>
          {list.map((t) => (
            <option value={t.id} key={t.id}>
              {t.name} · {t.minutes}분
            </option>
          ))}
        </select>
      </label>
      {item && (
        <>
          <label>
            소요시간(분)
            <input
              type="number"
              min={1}
              max={240}
              value={duration || ''}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
          </label>
          {pattern && (
            <label>
              <input type="checkbox" checked={use} onChange={(e) => setUse(e.target.checked)} />내 기록 반영
            </label>
          )}
          {end - from < duration ? (
            <p>
              남은 근무시간이 짧아요.{' '}
              {end - from >= 10 && (
                <button type="button" onClick={() => setDuration(10)}>
                  10분으로 변경
                </button>
              )}
            </p>
          ) : !rows ? (
            <p>구역별 출발편 확인 전이라 순위를 매길 수 없어요.</p>
          ) : !ranked.length ? (
            <p>선택할 수 있는 시간이 없어요.</p>
          ) : (
            ranked.map((w) => (
              <div key={w.start} className="seller-choice">
                <strong>
                  {interval(w)} · 출발 예정 {w.count}편
                </strong>
                <p>
                  터미널 출국장 예보 ·{' '}
                  {w.hours
                    .map(
                      (h) =>
                        clock(h.at) + ' ' + (h.count === undefined ? '미확인' : h.count.toLocaleString() + '명'),
                    )
                    .join(' / ')}
                </p>
                {past.some((r) => r.span!.end > w.start && r.span!.start < w.end) && (
                  <p>지난 근무 응대 시간과 겹쳐요.</p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    update({ ...book, plan: { day, task, start: w.start, end: w.end } });
                    close();
                  }}
                >
                  이 시간 선택
                </button>
              </div>
            ))
          )}
          <p>
            인천국제공항공사 · 운항 {source} · 예보 {forecastTime} KST
            <br />
            출발편과 시간대별 출국객 예보예요. 동료와 매장 대기를 먼저 확인하세요.
          </p>
        </>
      )}
      <button type="button" onClick={close}>
        닫기
      </button>
    </>
  );
  const selected = saved && list.find((x) => x.id === saved.task);
  return (
    <div className="seller" data-testid="seller-plan">
      {selected && saved && (
        <p>
          {selected.name} · {interval(saved)}{' '}
          <button type="button" onClick={() => update({ ...book, plan: undefined })}>
            취소
          </button>
        </p>
      )}
      <button
        type="button"
        ref={trigger}
        id="seller-time"
        className={now >= start ? 'shift-primary' : 'shift-edit'}
        aria-expanded={open}
        onClick={() => {
          if (open) return close();
          const small = window.matchMedia('(max-width: 767px)').matches;
          setMobile(small);
          setOpen(true);
          if (small) dialog.current?.showModal();
        }}
      >
        {selected ? '시간 변경' : '창고·보충 시간 찾기'}
      </button>
      <dialog className="seller-sheet" aria-label="업무 시간 찾기" ref={dialog} onClose={() => setOpen(false)}>
        {open && mobile && panel}
      </dialog>
      {open && !mobile && (
        <div
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
          }}
        >
          {panel}
        </div>
      )}
    </div>
  );
}
