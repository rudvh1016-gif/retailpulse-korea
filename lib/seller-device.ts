import { isValidKstDay, shiftKstDay } from './kst';
import { interval, type Span } from './seller-shift';
export type Task = {
  id: string;
  name: string;
  minutes: number;
  repeat: 'once' | 'favorite' | 'every';
  hidden?: boolean;
  chosen?: string;
  done?: string;
};
export type RecordEntry = { day: string; span: Span | null; compare: boolean; tasks: string[] };
export type Book = {
  tasks: Task[];
  entries: RecordEntry[];
  consent: boolean;
  skip?: string;
  off?: string;
  plan?: Span & { day: string; task: string };
};
export const empty = (): Book => ({ tasks: [], entries: [], consent: false });
export const recall = 'koretail-shift-recall-v1:';
export const library = 'koretail-shift-tasks-v1:';
export const firstKey = 'koretail-shift-first-v1';
export const suggestions = [
  ['tray', '시계 진열대 점검', 10],
  ['fit', '피팅 도구 준비', 10],
  ['tester', '테스터 정리', 10],
  ['shelf', '진열 상품 정리', 15],
  ['alternate', '대체 상품 확인', 10],
  ['pack', '포장재 미리 보충', 10],
  ['stock', '창고 방문', 20],
  ['display', '진열 변경', 30],
  ['count', '재고 점검', 40],
  ['meal', '식사 교대', 30],
].map(
  ([id, name, minutes]): Task => ({
    id: String(id),
    name: String(name),
    minutes: Number(minutes),
    repeat: 'favorite',
  }),
);
export const category = (name: string) =>
  /포장재|쇼핑백|포장지|포장\s*보충/.test(name) ? 'pack' : name.normalize('NFKC').replace(/\s/g, '').toLowerCase();
export function nameOf(raw: string) {
  if (typeof raw !== 'string' || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return '';
  const name = raw.trim().replace(/\s+/g, ' ');
  return Array.from(name).length <= 40 ? name : '';
}
export function getLocal(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function setLocal(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
export function parse<T>(key: string, initial: T, valid: (value: T) => boolean) {
  try {
    const raw = JSON.parse(getLocal(key) ?? 'null');
    if (raw && valid(raw)) return raw as T;
  } catch {
    /* blocked or malformed */
  }
  return initial;
}
export function recent(entries: RecordEntry[], today: string) {
  const unique = new Map<string, RecordEntry>();
  for (const row of entries) {
    if (
      !row ||
      !isValidKstDay(row.day) ||
      row.day < shiftKstDay(today, -89) ||
      row.day > today ||
      !Array.isArray(row.tasks)
    )
      continue;
    const s = row.span;
    if (
      s &&
      (!Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 0 || s.end > 1440 || s.start >= s.end)
    )
      continue;
    unique.set(row.day, {
      day: row.day,
      span: s ? { start: s.start, end: s.end } : null,
      compare: row.compare === true,
      tasks: row.tasks.filter((id) => typeof id === 'string').slice(0, 3),
    });
  }
  return [...unique.values()].sort((a, b) => b.day.localeCompare(a.day)).slice(0, 60);
}
export function readBook(scope: string, today: string): Book {
  const tasks = parse<Task[]>(
    library + scope,
    [],
    (x) =>
      Array.isArray(x) &&
      x.every(
        (t) =>
          t &&
          typeof t.id === 'string' &&
          typeof t.name === 'string' &&
          nameOf(t.name) &&
          Number.isSafeInteger(t.minutes) &&
          t.minutes > 0 &&
          t.minutes <= 240 &&
          ['once', 'favorite', 'every'].includes(t.repeat),
      ),
  );
  const data = parse<Book>(recall + scope, empty(), (x) => Array.isArray(x.entries));
  const entries = recent(data.entries, today);
  return { tasks, entries, consent: data.consent === true, skip: data.skip, off: data.off, plan: data.plan };
}
export function saveBook(scope: string, book: Book) {
  const { tasks, ...records } = book;
  const ok = setLocal(library + scope, tasks.length ? JSON.stringify(tasks) : null);
  return setLocal(recall + scope, JSON.stringify(records)) && ok;
}
export function listed(book: Book) {
  const hidden = book.tasks.filter((t) => t.hidden).map((t) => category(t.name));
  return [
    ...book.tasks,
    ...suggestions.filter((t) => !book.tasks.some((x) => x.id === t.id || category(x.name) === category(t.name))),
  ].filter((t) => !t.hidden && !hidden.includes(category(t.name)));
}
export function pending(book: Book, day: string) {
  if (day === book.off) return [];
  return book.tasks
    .filter((t) => !t.hidden && t.chosen && t.chosen <= day && t.done !== day && (!t.done || t.repeat === 'every'))
    .slice(0, 3);
}
export function repeated(entries: RecordEntry[]) {
  const valid = entries.filter((row) => row.compare && row.span && row.span.end - row.span.start === 60);
  if (valid.length < 3) return null;
  const best = valid
    .map((x) => ({ span: x.span!, hits: valid.filter((r) => interval(r.span!) === interval(x.span!)).length }))
    .sort((a, b) => b.hits - a.hits)[0];
  return best.hits >= 2 ? { ...best, total: valid.length } : null;
}
