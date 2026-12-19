import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET as privacy } from '../app/privacy/route';
import { GET as support } from '../app/support/route';
import { serviceDocument } from '../lib/service-documents';

test('both public paths work without scripts, accounts or runtime bindings', async () => {
  for (const [route, other] of [[privacy, 'support'], [support, 'privacy']] as const) {
    const response = await route();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/html; charset=utf-8/i);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.deepEqual((response.headers.get('cache-control') ?? '').split(',').map(value => value.trim()).sort(),
      ['no-store', 'no-transform']);
    assert.doesNotMatch(response.headers.get('content-security-policy') ?? '', /(?:^|;)\s*(?:script-src(?:-elem)?|connect-src)\s+(?!'none')/i);
    assert.match(response.headers.get('content-security-policy') ?? '', /default-src 'none'/);
    const page = await response.text();
    assert.match(page, /<html lang="ko">/);
    assert.match(page, /<h1>[^<]+<\/h1>/);
    assert.ok(page.includes('href="/' + other + '"'));
    assert.match(page, /data-policy="information"/);
    assert.doesNotMatch(page, /<script|<iframe|<form|mailto:|@gmail|\/worker-iphone|<h1>개인정보처리방침<\/h1>/i);
  }
});

test('web settings, app controls, public data and public issue limits remain separate', async () => {
  const info = await (await privacy()).text();
  for (const item of ['Google Analytics', '선택적 이용 통계', 'Cloudflare', '기기 데이터 초기화', '백업', '유입', '이용 목적',
    '2026년 12월 15일', '도시 수준', '세부 기기 정보를 수집합니다', '향상된 측정과 Google 신호 데이터 수집은 사용하지',
    '이벤트 데이터 보관 기간은 2개월', '사용자 데이터 보관 기간은 14개월', '사용자 식별자의 보관 기간을 다시 계산',
    '표준 집계 보고서에는 적용되지', '현재 탭에서만']) {
    assert.ok(info.includes(item), item);
  }
  const help = await (await support()).text();
  for (const item of ['공항현황', '국가별 흐름', '근무 브리핑', '15095066', '15140153', '15161098', '공개', '개인정보', 'github.com/rudvh1016-gif/retailpulse-korea/issues']) {
    assert.ok(help.includes(item), item);
  }
});

const approved = {
  publish: true, scope: 'web-iphone', version: 'v1', effectiveDate: '2025-02-28',
  operator: 'Example & <operator>', email: 'desk@koretail.test',
  processing: 'approved <script>unsafe</script>', rights: 'rights text', retention: 'retention text',
  providers: 'providers text', overseas: 'transfer text', logs: 'logs text',
};

test('missing approval, partial records, invalid dates and malformed contacts never leak a contact', async () => {
  for (const input of [
    '{', JSON.stringify(null), JSON.stringify([]), JSON.stringify({...approved, publish: undefined}),
    ...[ {publish: 'true'}, {scope: 'web'}, {retention: ' '}, {logs: null}, {effectiveDate: '2026-02-30'},
      {effectiveDate: '3000-01-01'}, {email: 'bad@'}, {email: 'bad@bad.test?bcc=recipient'},
      {email: 'name@domain.test\nother'}, {rights: 'x'.repeat(21_000)} ]
      .map(patch => JSON.stringify({...approved, ...patch})),
  ]) {
    for (const page of ['privacy', 'support'] as const) {
      const html = await (await serviceDocument(page, input)).text();
      assert.match(html, /data-policy="information"/);
      assert.doesNotMatch(html, /mailto:|koretail\.test|unsafe|Example &/);
    }
  }
});

test('approved plain text is escaped and the same contact is visible on both paths', async () => {
  for (const page of ['privacy', 'support'] as const) {
    const html = await (await serviceDocument(page, JSON.stringify(approved))).text();
    assert.match(html, /data-policy="published"/);
    assert.ok(html.includes('href="mailto:desk@koretail.test"'));
    assert.ok(html.includes('Example &amp; &lt;operator&gt;'));
    assert.doesNotMatch(html, /<script>|<operator>/);
    if (page === 'privacy') {
      assert.ok(html.includes('approved &lt;script&gt;unsafe&lt;/script&gt;'));
      for (const item of ['rights text','retention text','providers text','transfer text','logs text','2025-02-28']) assert.ok(html.includes(item));
    }
  }
});

test('standalone support never publishes a draft, operator or policy status', async () => {
  const draft = JSON.stringify({ ...approved, publish: false });
  for (const page of ['support', 'privacy'] as const) {
    for (const raw of [null, draft, '{']) {
      const html = await (await serviceDocument(page, raw, 'help+app@example.test')).text();
      assert.match(html, /data-policy="information" data-contact="available"/);
      assert.equal(html.split('mailto:').length, 2);
      assert.ok(html.includes('href="mailto:help+app@example.test">help+app@example.test</a>'));
      assert.doesNotMatch(html, /desk@|Example &|unsafe|<h1>개인정보처리방침<\/h1>/);
    }
    const full = await (await serviceDocument(page, JSON.stringify(approved), 'help@example.test')).text();
    assert.match(full, /data-policy="published" data-contact="available"/);
    assert.match(full, /mailto:desk@koretail\.test/);
    assert.doesNotMatch(full, /help@example/);
  }
});

test('invalid mailbox values do not render as links or HTML', async () => {
  for (const value of [null, 1, {}, 'desk@example.test\n', 'a@b.test?bcc=x', 'a@b.test,a@c.test',
    'a@example.test%0d', 'a@<script>.test', 'a..b@example.test', '.a@b.test', 'a@-b.test',
    'a'.repeat(65) + '@b.test', 'a@b.test\r\nCc: a@example.test', 'a@b@c.test']) {
    const html = await (await serviceDocument('support', null, value)).text();
    assert.match(html, /data-contact="unavailable"/);
    assert.doesNotMatch(html, /mailto:|<script>/);
  }
});

test('mobile guidance does not extend a previously approved iPhone-only policy to Android', async () => {
  for (const page of ['support','privacy'] as const) {
    const old = await (await serviceDocument(page, JSON.stringify(approved))).text();
    assert.match(old, /data-scope="web-iphone"/);
    assert.doesNotMatch(old, /Android/);
    const mobile = await (await serviceDocument(page, JSON.stringify({...approved,scope:'web-iphone-android'}))).text();
    assert.match(mobile, /data-scope="web-iphone-android"/);
    for (const text of ['Android', 'iPhone', '선택한 조 초기화','인계 내용 공유','앱 데이터 모두 지우기','특이사항']) assert.ok(mobile.includes(text));
    assert.doesNotMatch(mobile, /‘기기 데이터 초기화’를 누르세요/);
  }
});

test('temporary shift memos and retained browser data have distinct explanations', async () => {
  const info = await (await privacy()).text();
  const help = await (await support()).text();
  for (const text of ['메모는 기기에 따로 저장하지 않습니다','공유한 메시지는 그대로','인계 미리보기를 닫으면','Safari','브라우저의 사이트 설정']) {
    assert.ok(info.includes(text), text);
  }
  assert.match(help,/인계 내용 공유.*미리보기.*공유창 열기/);
  assert.match(help,/iPhone에서 연결이 끊기면 당일/);
});
