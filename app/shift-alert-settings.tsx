'use client';
import { useEffect, useState, useRef } from 'react';
import { getLocal, setLocal, parse } from '../lib/seller-device';
import { clock, region, type Zone } from '../lib/seller-shift';
import { shiftKstDay } from '../lib/kst';
import { validPlan, due, type AlertPlan } from '../lib/shift-alerts';

const api = '/api/shift-push',
  ownerKey = 'koretail-push-device-v1',
  prefs = 'koretail-push-plan-v1',
  later = 'koretail-push-later-v1',
  cancelling = 'koretail-push-remove-v1';
type State = { owner: string; plan: AlertPlan; scope: string };
type Props = {
  today: string;
  terminal: 'T1' | 'T2';
  zone: Zone;
  start: number;
  end: number;
  tasks: boolean;
  off?: string;
  scope: string;
  suggest: boolean;
};
type Setup = { registration: ServiceWorkerRegistration; key: Uint8Array<ArrayBuffer> };
const config = () =>
  parse<State | null>(prefs, null, (s) => !!s && validPlan(s.plan) && s.owner === getLocal(ownerKey));
const toBytes = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (x) => x.charCodeAt(0));
function capability() {
  const saved = getLocal(ownerKey);
  if (saved) return saved;
  const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  if (!setLocal(ownerKey, secret)) throw Error('storage');
  return secret;
}
async function post(method: 'POST' | 'PATCH' | 'DELETE', data: object) {
  const response = await fetch(api, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || (await response.json()).state !== (method === 'DELETE' ? 'off' : 'active'))
    throw Error('registration');
}
async function unsubscribe(owner: string) {
  setLocal(cancelling, '1');
  const registration = await navigator.serviceWorker
    ?.getRegistration('/shift-notifications/')
    .catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  // Stop device delivery even if a transient failure delays server removal.
  const [server, device] = await Promise.allSettled([post('DELETE', { owner }), subscription?.unsubscribe()]);
  if (server.status !== 'fulfilled' || device.status !== 'fulfilled' || device.value === false)
    throw Error('pending');
  setLocal(prefs, null);
  setLocal(cancelling, null);
}
function support() {
  if (!window.isSecureContext || window.self !== window.top) return '보안 연결의 기본 창에서 열어 주세요.';
  if (
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
    !matchMedia('(display-mode: standalone)').matches &&
    !(navigator as Navigator & { standalone?: boolean }).standalone
  )
    return 'iOS 16.4 이상 · Safari 공유 → 홈 화면에 추가 → 아이콘으로 열기. 다른 브라우저의 설정은 이어지지 않아요.';
  if (!('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window))
    return '이 브라우저에서는 웹 푸시를 지원하지 않아요. 기본 브라우저에서 열어 주세요.';
  return '';
}
const denied = '브라우저의 사이트 설정이나 기기 설정에서 알림 권한을 확인해 주세요.';
export function ShiftAlerts({ today, terminal, zone, start, end, tasks, off, scope, suggest }: Props) {
  const [setup, ready] = useState<Setup | null>(null),
    [notice, say] = useState('알림 지원 확인 중'),
    [linked, link] = useState<State | null>(null);
  const [busy, wait] = useState(false),
    [blocked, block] = useState(false),
    [muted, mute] = useState(() => Number(getLocal(later)) > Date.now());
  const settings = useRef<HTMLDetailsElement>(null);
  const previous = config();
  const [plan, change] = useState<AlertPlan>(() =>
    previous?.scope === scope && due(previous.plan) > Date.now()
      ? previous.plan
      : {
          day: '',
          terminal,
          zone,
          start,
          end,
          country: 'JP',
          when: 'morning',
          early: false,
          peak: true,
          destination: false,
          holiday: false,
          task: false,
        },
  );
  const [needDate, requestDate] = useState(false);
  const [expanded, expand] = useState(() => typeof location !== 'undefined' && location.hash === '#shift-alerts');
  const [removePending, pending] = useState(() => !!getLocal(cancelling));
  const initial = useRef(plan);
  useEffect(() => {
    let alive = true;
    async function prepare() {
      const error = support();
      if (error) {
        if (alive) say(error);
        return;
      }
      if (Notification.permission === 'denied') {
        if (alive) {
          block(true);
          say(denied);
        }
        return;
      }
      const response = await fetch(api, {
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error('off');
      const value = await response.json();
      if (value.state !== 'ready' || !value.key) throw Error('off');
      const registration = await navigator.serviceWorker.register('/shift-push.js', {
        scope: '/shift-notifications/',
      });
      const worker = registration.installing ?? registration.waiting;
      if (!registration.active && worker)
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('install')), 8000);
          const check = () => {
            if (worker.state === 'activated' || worker.state === 'redundant') {
              clearTimeout(timer);
              worker.removeEventListener('statechange', check);
              if (worker.state === 'activated') resolve();
              else reject(Error('install'));
            }
          };
          worker.addEventListener('statechange', check);
          check();
        });
      if (!alive || !registration.active) return;
      const key = toBytes(value.key);
      ready({ registration, key });
      say('');
      const state = config();
      if (getLocal(cancelling)) return;
      if (
        state &&
        state.plan.day >= today &&
        Notification.permission === 'granted' &&
        due(state.plan) > Date.now()
      ) {
        const sub = await registration.pushManager.getSubscription();
        if (!alive) return;
        if (!sub) {
          say('기기 구독이 만료됐어요. 알림을 다시 연결해 주세요.');
          return;
        }
        // Reconcile only a consented registration, with the same date and settings.
        if (state.scope === scope) {
          try {
            await post('PATCH', { owner: state.owner, device: sub.toJSON(), plan: state.plan });
            if (alive) link(state);
          } catch {
            if (alive) say('서버 등록을 확인하지 못했어요. 다시 연결해 주세요.');
          }
        } else say('다른 근무의 알림이 있어요. 새 설정을 저장하면 교체돼요.');
      }
    }
    prepare().catch(() => {
      if (alive) say('운영 알림 연결 전이에요. 브리핑은 그대로 볼 수 있어요.');
    });
    return () => {
      alive = false;
    };
  }, [scope, today]);
  function edit(patch: Partial<AlertPlan>) {
    change((p) => ({ ...p, ...patch }));
  }
  const planned = validPlan(plan) && plan.day !== off;
  async function stop() {
    if (busy) return;
    const owner = getLocal(ownerKey);
    if (!owner) return;
    wait(true);
    link(null);
    try {
      await unsubscribe(owner);
      pending(false);
      say('알림을 껐어요.');
      edit({ task: false, day: '' });
    } catch {
      pending(true);
      say('해제 대기 중 · 연결 후 다시 시도해 주세요.');
    } finally {
      wait(false);
    }
  }
  async function enable() {
    if (busy || !setup || blocked) return;
    // No awaited work, analytics or intermediate dialog before user activation.
    try {
      const permission =
        Notification.permission === 'default'
          ? Notification.requestPermission()
          : Promise.resolve(Notification.permission);
      wait(true);
      const decision = await permission;
      if (decision !== 'granted') {
        block(decision === 'denied');
        say(decision === 'denied' ? denied : '알림이 꺼져 있어요.');
        return;
      }
      if (!planned || due(plan) <= Date.now() || (plan.task && !tasks)) {
        requestDate(true);
        expand(true);
        say('수신할 근무일과 가능한 시간을 정해 주세요.');
        return;
      }
      const owner = capability();
      const manager = setup.registration.pushManager;
      const subscription =
        (await manager.getSubscription()) ??
        (await manager.subscribe({ userVisibleOnly: true, applicationServerKey: setup.key }));
      const state = { plan, owner, scope };
      await post('POST', { owner, device: subscription.toJSON(), plan });
      if (!setLocal(prefs, JSON.stringify(state))) {
        await unsubscribe(owner);
        throw Error('storage');
      }
      link(state);
      say('알림 켜짐 · 지정한 근무일에만 확인해요.');
      requestDate(false);
    } catch {
      say('서버에 연결하지 못했어요. 새 알림은 등록되지 않았어요.');
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!linked || busy || linked.scope !== scope) return;
    const allOff = linked.plan.day === off;
    if (!allOff && (!linked.plan.task || tasks)) return;
    const next = { ...linked.plan, task: false };
    let live = true;
    async function sync(state: State) {
      try {
        if (allOff || !validPlan(next) || !setup) throw Error('cancel');
        const device = await setup.registration.pushManager.getSubscription();
        if (!device) throw Error('missing');
        await post('POST', { owner: state.owner, device: device.toJSON(), plan: next });
        const value = { ...state, plan: next };
        setLocal(prefs, JSON.stringify(value));
        if (live) {
          link(value);
          edit({ task: false });
          say('준비 알림만 해제했어요.');
        }
      } catch {
        try {
          await unsubscribe(state.owner);
          if (live) {
            link(null);
            say('알림을 해제했어요.');
          }
        } catch {
          if (live) {
            pending(true);
            link(null);
            say('알림 해제 대기 중');
          }
        }
      }
    }
    void sync(linked);
    return () => {
      live = false;
    };
  }, [tasks, linked, off, scope, busy, setup]);
  const invite = suggest && !muted && !blocked && !linked && !removePending;
  const timing =
    plan.when === 'evening' ? '전날 20:00' : start >= 60 ? '당일 ' + clock(start - 60) : '전날 시간을 선택하세요';
  const active = linked && JSON.stringify(linked.plan) === JSON.stringify(plan);
  const selected = [
    plan.peak ? '집중 시간' : '',
    plan.destination ? '목적지' : '',
    plan.holiday ? '연휴' : '',
    plan.task ? '준비사항' : '',
  ].filter(Boolean);
  const preview = (
    <p>
      알림 예시 · 다음 근무에 확인할 변화가 있어요
      <br />
      {plan.day || '근무일 미지정'} · {timing} · {selected.join(' · ') || '소식 미선택'}
      <br />이 기기의 구독 주소·키와 선택 조건만 암호화해 서버에 저장해요. 업무 이름은 보내지 않아요.{' '}
      <a href="#shift-privacy" onClick={() => expand(true)}>
        보관·해제 방법
      </a>
    </p>
  );
  const button = (
    <button
      type="button"
      className="shift-primary"
      disabled={busy || !setup || blocked || removePending || !!active || (needDate && !planned)}
      onClick={enable}
    >
      {active ? '알림 켜짐' : linked || needDate ? '알림 설정 저장' : '알림 켜기'}
    </button>
  );
  return (
    <div className="seller" id="shift-alerts">
      {invite && !expanded && (
        <>
          <h3>내 구역 출발편이 평소와 다른 날만 알려드릴까요?</h3>
          {preview}
          {button}
          <button
            type="button"
            onClick={() => {
              mute(true);
              setLocal(later, String(Date.now() + 14 * 86400000));
            }}
          >
            나중에
          </button>
        </>
      )}
      {tasks && !plan.task && !expanded && (
        <button
          type="button"
          onClick={() => {
            edit({ task: true });
            expand(true);
          }}
        >
          다음 근무에 알림 받기
        </button>
      )}
      <details ref={settings} open={expanded} onToggle={(e) => expand(e.currentTarget.open)}>
        <summary>{linked ? '알림 설정' : invite ? '받을 소식·시간 설정' : '근무 알림'}</summary>
        {preview}
        <label>
          받을 근무일
          <input
            type="date"
            value={plan.day}
            min={today}
            max={shiftKstDay(today, 30)}
            onChange={(e) => edit({ day: e.target.value })}
          />
        </label>
        <label>
          받을 시간
          <select
            value={plan.when}
            onChange={(e) => edit({ when: e.target.value as AlertPlan['when'], early: false })}
          >
            <option value="evening">전날 저녁 8시</option>
            <option value="morning" disabled={start < 60}>
              당일 출근 60분 전
            </option>
          </select>
        </label>
        {plan.when === 'morning' && start < 480 && (
          <label>
            <input type="checkbox" checked={plan.early} onChange={(e) => edit({ early: e.target.checked })} />
            오전 7시 전에도 받기
          </label>
        )}
        <label>
          관심 목적지
          <select value={plan.country} onChange={(e) => edit({ country: e.target.value })}>
            {['JP', 'CN', 'VN', 'TW', 'US', 'TH', 'HK', 'SG', 'AU', 'CA', 'PH', 'MY'].map((x) => (
              <option key={x} value={x}>
                {region(x)}
              </option>
            ))}
          </select>
        </label>
        {(['peak', 'destination', 'holiday', 'task'] as const).map((k, i) =>
          k === 'task' && !tasks ? null : (
            <label key={k}>
              <input type="checkbox" checked={plan[k]} onChange={(e) => edit({ [k]: e.target.checked })} />
              {
                ['출발편 집중 시간 이동', '관심 목적지 증가·비중 변화', '확인된 연휴 시작', '준비사항 한 번 알림'][
                  i
                ]
              }
            </label>
          ),
        )}
        <p id="shift-privacy">
          수집 시각과 알림 확인 시각은 달라요. 근거가 있는 날에만 하루 한 번 안내해요. 자료가 없으면 건너뜁니다.
          해제 시 서버에서 삭제하고, 예약 후 48시간이 지나면 정리 대상이 됩니다.
        </p>
        {button}
        <button
          type="button"
          onClick={() => {
            change(linked?.plan ?? initial.current);
            expand(false);
          }}
        >
          취소
        </button>
        {previous && (
          <button type="button" disabled={busy} onClick={stop}>
            이번 근무 건너뛰기
          </button>
        )}
      </details>
      {(previous || removePending) && (
        <button type="button" disabled={busy} onClick={stop}>
          {removePending ? '해제 다시 시도' : '알림 전체 끄기'}
        </button>
      )}
      <p role="status">{notice}</p>
    </div>
  );
}
