import { test, expect, type Page } from '@playwright/test';
import { day, fixtures, saveShift } from './fixtures/seller';
const url = '/ko?insight=briefing&date=' + day;
const btn = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
for (const width of [320, 390, 430, 768, 1440])
  test('seller controls, keyboard and language privacy ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await fixtures(page);
    await page.goto(url);
    await saveShift(page);
    await expect(page.getByTestId('seller-brief').locator('.seller-area>strong')).toHaveText('2편');
    await expect(page.getByTestId('shift-count').locator('strong')).toHaveText('4');
    await page.getByLabel('서편만 보기').check();
    await expect(page.getByTestId('seller-brief').locator('.seller-area>strong')).toHaveText('1편');
    await page.getByText('구역별 비교', { exact: true }).click();
    await page.getByLabel('이번에만 볼 구역').selectOption('EAST');
    await expect(page.getByLabel('서편만 보기')).toBeChecked();
    const entry = btn(page, '창고·보충 시간 찾기');
    await entry.focus();
    await page.keyboard.press('Enter');
    const plan = page.getByTestId('seller-plan');
    await plan.getByRole('combobox', { name: '할 일', exact: true }).selectOption('stock');
    await expect(plan.getByText('이 시간 선택')).toHaveCount(2);
    await plan.getByText('이 시간 선택').first().click();
    await expect(entry.or(btn(page, '시간 변경'))).toBeFocused();
    await expect(plan).toContainText('13:00–13:20');
    await page.getByTestId('seller-talk').locator('summary').click();
    await page.getByRole('combobox', { name: '안내 상황' }).selectOption('0');
    await btn(page, '응대판 열기').click();
    const talk = page.getByRole('dialog', { name: '응대판' });
    await expect(talk).toContainText('表带松紧怎么样？');
    await talk.getByText('正合适').click();
    await expect(talk).toContainText('잘 맞아요');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(talk).not.toContainText('잘 맞아요');
    await page.keyboard.press('Escape');
    await expect(btn(page, '응대판 열기')).toBeFocused();
    await btn(page, '본사 보고').click();
    const closing = page.getByTestId('closing-editor');
    await closing.locator('summary').click();
    await closing.getByRole('textbox', { name: '보고 양식', exact: true }).fill('A\nB');
    const box = closing.locator('textarea');
    await box.press('Home');
    await closing.getByRole('button', { name: '날짜', exact: true }).click();
    await expect(box).toHaveValue('A\n[날짜]B');
    await btn(page, '대표로 지정').click();
    await page.reload();
    await btn(page, '본사 보고').click();
    await closing.locator('summary').click();
    await expect(box).toHaveValue('A\n[날짜]B');
    await expect(closing.getByTestId('closing-text')).toContainText(day);
    await expect(btn(page, '마감 문구 복사')).toBeDisabled();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(1);
  });
test('two visits keep tasks and records private, scope them and explicitly share only one item', async ({
  page,
}) => {
  const task = '시착용 트레이 닦기',
    requests: string[] = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await fixtures(page);
  page.on('request', (req) => requests.push(decodeURI(req.url()) + (req.postData() ?? '')));
  await page.clock.setFixedTime(new Date(day + 'T14:40:00+09:00'));
  await page.goto(url);
  await saveShift(page);
  const list = page.getByTestId('seller-tasks');
  await list.locator('summary').click();
  await list.locator('.seller-line').filter({ hasText: '포장재' }).getByText('숨기기').click();
  await btn(page, '＋ 직접 입력').click();
  await page.getByRole('textbox', { name: '업무 이름' }).fill(task);
  await btn(page, '저장하고 선택').click();
  await btn(page, '09:00–10:00').click();
  const short = page.getByTestId('handoff-preview');
  await expect(short).not.toContainText(task);
  await expect(short).not.toContainText('09:00');
  const select = page.locator('[name=handoff-task]');
  await expect(select).not.toContainText('포장재');
  await select.selectOption({ label: task });
  await expect(short).toContainText(task);
  expect((await short.innerText()).split('\n').length).toBeLessThanOrEqual(5);
  await page.reload();
  await expect(short).not.toContainText(task);
  await expect(list).toContainText(task);
  await btn(page, '내일도 같은 시간으로 보기').click();
  await expect(page.getByTestId('seller-brief')).toContainText('지난 근무(' + day + ')에는 09:00–10:00');
  await expect(list.getByText(task + ' · 15분', { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId('seller-brief')).toContainText('아직 확인 중');
  await btn(page, '창고·보충 시간 찾기').click();
  const options = page.getByTestId('seller-plan').locator('select');
  await expect(options).toContainText(task);
  await expect(options).not.toContainText('포장재');
  await page.keyboard.press('Escape');
  await list.getByText('완료', { exact: true }).click();
  await page.reload();
  await expect(list).not.toContainText(task);
  expect(requests.join(' ')).not.toContain(task);
});
for (const result of ['granted', 'denied', 'default'] as const)
  test('push permission requires direct activation and server success ' + result, async ({ page }) => {
    await fixtures(page);
    const calls: string[] = [];
    await page.route('**/api/shift-push', (route) => {
      const req = route.request(),
        method = req.method();
      calls.push(method);
      if (method === 'POST') expect(Object.keys(req.postDataJSON()).sort()).toEqual(['device', 'owner', 'plan']);
      return route.fulfill({
        json:
          method === 'GET'
            ? { state: 'ready', key: 'A'.repeat(87) }
            : { state: method === 'POST' ? 'active' : 'off' },
      });
    });
    await page.addInitScript((decision) => {
      const stats = { requests: 0, activated: false, subscriptions: 0, cancelled: 0 };
      Reflect.set(window, 'pushFixture', stats);
      let permission: NotificationPermission = 'default';
      const fixture = {
        get permission() {
          return permission;
        },
        requestPermission() {
          stats.requests++;
          stats.activated = navigator.userActivation.isActive;
          permission = decision;
          return Promise.resolve(decision);
        },
      };
      Object.defineProperty(window, 'Notification', { value: fixture });
      const sub = {
        toJSON: () => ({ endpoint: 'https://example.invalid/fixture' }),
        unsubscribe: async () => {
          stats.cancelled++;
          return true;
        },
      };
      const pushManager = {
        getSubscription: async () => (stats.subscriptions ? sub : null),
        subscribe: async () => {
          stats.subscriptions++;
          return sub;
        },
      };
      const reg = { active: true, pushManager };
      Object.defineProperty(window, 'PushManager', { value: class {} });
      Object.defineProperty(navigator, 'serviceWorker', {
        value: {
          register: async () => reg,
          getRegistration: async () => reg,
          addEventListener() {},
          removeEventListener() {},
        },
      });
    }, result);
    await page.goto(url);
    await saveShift(page);
    const stats = () => page.evaluate(() => Reflect.get(window, 'pushFixture'));
    await expect(btn(page, '알림 켜기')).toBeEnabled();
    expect((await stats()).requests).toBe(0);
    await btn(page, '알림 켜기').click();
    expect(await stats()).toMatchObject({ requests: 1, activated: true, subscriptions: 0 });
    expect(calls).not.toContain('POST');
    if (result === 'granted') {
      await page.getByLabel('받을 근무일').fill('2026-11-02');
      await page.getByLabel('오전 7시 전에도 받기').check();
      await btn(page, '알림 설정 저장').click();
      await expect(btn(page, '알림 켜짐')).toBeVisible();
      expect(await stats()).toMatchObject({ requests: 1, subscriptions: 1 });
      await btn(page, '알림 전체 끄기').click();
      await expect(page.getByText('알림을 껐어요.', { exact: true })).toBeVisible();
      expect(calls.filter((m) => m !== 'GET')).toEqual(['POST', 'DELETE']);
      expect((await stats()).cancelled).toBe(1);
    } else if (result === 'denied') await expect(page.getByText(/사이트 설정이나 기기 설정/)).toBeVisible();
    else await expect(page.getByText('알림이 꺼져 있어요.', { exact: true })).toBeVisible();
  });

test('temporary use, blocked local records, changing area and deleting a task cannot leak into later visits', async ({
  page,
}) => {
  await fixtures(page);
  await page.setViewportSize({ width: 320, height: 768 });
  await page.clock.setFixedTime(new Date(day + 'T14:40:00+09:00'));
  await page.goto(url);
  await saveShift(page);
  const list = page.getByTestId('seller-tasks');
  const task = '작은 시계 관리';
  const add = async () => {
    await list.locator('summary').click();
    await btn(page, '＋ 직접 입력').click();
    await page.getByRole('textbox', { name: '업무 이름' }).fill(task);
    await btn(page, '저장하고 선택').click();
    await expect(list).toContainText(task);
  };
  const books = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => /^koretail-shift-(tasks|recall)/.test(k)));
  await page.getByLabel(/이번만 보기 · 업무/).check();
  await add();
  await btn(page, '09:00–10:00').click();
  expect(await books()).toEqual([]);
  await page.reload();
  await expect(list).not.toContainText(task);
  await add();
  await page.getByLabel('서편만 보기').check();
  await expect(list).not.toContainText(task);
  await page.getByLabel('서편만 보기').uncheck();
  await list.locator('summary').click();
  await list.locator('.seller-line').filter({ hasText: task }).getByRole('button', { name: '삭제' }).click();
  await page.reload();
  await expect(list).not.toContainText(task);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('koretail-shift-')) throw new DOMException('Storage blocked', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  });
  await add();
  await expect(page.getByText('저장하지 못했어요. 이번 화면에서만 유지돼요.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(list).not.toContainText(task);
});
