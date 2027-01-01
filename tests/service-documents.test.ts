import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { GET as privacy } from '../app/privacy/route';
import { GET as support } from '../app/support/route';
import { serviceDocument } from '../lib/service-documents';

test('the Android policy is reachable from the generic privacy page and offers private feedback', async () => {
  const webPolicy = await (await privacy()).text();
  assert.ok(webPolicy.includes('href="/android/privacy.html"'));
  const androidPolicy = await readFile('public/android/privacy.html', 'utf8');
  assert.match(androidPolicy, /<h1>코리테일 Android 개인정보처리방침<\/h1>/);
  assert.match(androidPolicy, /id="feedback"/);
  assert.match(androidPolicy, /href="mailto:[^"]+"/);
  assert.doesNotMatch(androidPolicy, /<script|<iframe|<form/i);
});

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
      assert.doesNotMatch(html, /운영자 코리테일/);
      assert.match(html, /지체 없이 삭제/);
      assert.equal(html.split('mailto:').length, 2);
      assert.ok(html.includes('href="mailto:help+app@example.test">help+app@example.test</a>'));
      assert.doesNotMatch(html, /desk@|Example &|unsafe|<h1>개인정보처리방침<\/h1>/);
    }
    const full = await (await serviceDocument(page, JSON.stringify(approved), 'help@example.test')).text();
    assert.match(full, /data-policy="published" data-contact="available"/);
    assert.match(full, /mailto:desk@koretail\.test/);
    assert.doesNotMatch(full, /help@example|지체 없이 삭제/);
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

test('shared mobile screens explain real iPhone deletion controls and keep exported copies distinct', async () => {
  for (const page of ['support', 'privacy'] as const) {
    for (const policy of [undefined, JSON.stringify(approved)]) {
      const body = await (await serviceDocument(page, policy, approved.email)).text();
      for (const term of ['이 양식 삭제', 'Safari', '앱 삭제', '앱 정리하기', '공유한 사본', '기기 데이터 초기화']) {
        assert.ok(body.includes(term), page + ' ' + term);
      }
      for (const term of ['모두 삭제', '기록 삭제', '사진 제거', '변경 마치기', 'Google Analytics로 이용 통계를 보내지 않습니다']) {
        assert.ok(body.includes(term), page + ' ' + term);
      }
      assert.doesNotMatch(body, /앱은 처음 실행할 때 이용 통계를/);
      assert.doesNotMatch(body, /근무 설정에서 ‘기기 데이터 초기화’/);
      assert.match(body, /https:\/\/support.apple.com\/ko-kr\/108429/);
    }
  }
});

test('public operator requires separate opt-in and a valid mailbox, and cannot override a published policy', async () => {
  for (const page of ['support','privacy'] as const) {
    const render = async (email: string, operator: string, raw: string|null = null) =>
      (await serviceDocument(page,raw,email,operator)).text();
    const html = await render('help@example.test','홍길동');
    assert.match(html,/운영자 홍길동 · <a href="mailto:help@example.test"/);
    assert.doesNotMatch(html,/30일 이내|data-policy="published"/);
    assert.doesNotMatch(await render('invalid','홍길동'),/홍길동/);
    assert.doesNotMatch(await render('help@example.test','<b>홍길동<\/b>'),/홍길동/);
    assert.doesNotMatch(await render('help@example.test','홍길동',JSON.stringify(approved)),/홍길동/);
  }
});

test('help separates observed and forecast weather and identifies the online exchange rate', async () => {
  const html = await (await support()).text();
  for (const id of ['15059455', '15084084']) assert.ok(html.includes('https://www.data.go.kr/data/' + id + '/openapi.do'));
  assert.match(html, /인천공항 관측/);
  assert.match(html, /예보 표시/);
  assert.match(html, /모바일 웹과 iPhone 앱에서 신라인터넷면세점/);
  assert.match(html, /환승 예고.*도착 기준/);
  assert.match(html, /오프라인 매장/);
});

test('publication flag cannot accidentally publish unfinished policy fields', async () => {
  for (const page of ['privacy', 'support'] as const) {
    for (const overseas of ['[공개 전 서비스별 이전 국가 확인]', '[접속 기록 보관·파기 기간 확인 필요]']) {
      const text = await (await serviceDocument(page, JSON.stringify({...approved, overseas}))).text();
      assert.match(text, /data-policy="information"/);
      assert.ok(!text.includes(overseas) && !text.includes(approved.email));
    }
  }
});

test('an unresolved transfer cannot be published even when publish was selected', async()=>{
  for (const overseas of ['[이전 국가 미확정]', '이전 근거 확인 중', 'TBD', '추후 기재', '국외 이전 [검토 필요]']) {
    const page=await (await serviceDocument('privacy',JSON.stringify({...approved,overseas}))).text();
    assert.match(page,/data-policy="information"/);
    assert.doesNotMatch(page,/desk@koretail.test/);
  }
});

test('interim facts distinguish host logs, analytics and mail without third party requests',async()=>{
  const page=await (await serviceDocument('privacy',null,'test@gmail.com')).text();
  for(const item of ['호출 로그','진단 기록','7일','Gmail','국외 처리','보낸 편지함','법정대리인','거부']) assert.ok(page.includes(item),item);
  assert.doesNotMatch(page,/<script|<iframe|<form|<img|data-policy="published"/);
  assert.doesNotMatch(await (await serviceDocument('privacy',null,'test@example.org')).text(),/Gmail/);
  assert.doesNotMatch(await (await serviceDocument('privacy',JSON.stringify(approved))).text(),/확정하지 못했습니다/);
});

test('transfer caveats anywhere in the policy keep the entire draft private',async()=>{
  for(const field of ['processing','rights','retention','providers','overseas','logs']){
    const html=await (await serviceDocument('privacy',JSON.stringify({...approved,[field]:'TBD'}))).text();
    assert.match(html,/data-policy="information"/);
    assert.doesNotMatch(html,/desk@koretail.test/);
  }
});

test('iPhone policy is independent of the web draft and uses only public contacts', async () => {
  const draft = JSON.stringify({...approved, publish:false, email:'private@example.org'});
  const html = await (await serviceDocument('iphone-privacy',draft,'help@gmail.com','공개 담당자')).text();
  for(const text of ['data-policy="published"','data-scope="iphone"','iPhone 앱 개인정보처리방침','시행일','공개 담당자',
    'mailto:help@gmail.com','국외 이전','처리 정지','동의 철회','온라인 연결 설정','7일','앱 삭제','Gmail','백업','사진 제거',
    '제28조의8','Cloudflare','대리인','privacyquestions@cloudflare.com']) assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/private@example|영구 식별자|미확정|<script|<form|<iframe|웹 출국장 알림|선택적 이용 통계 변경/);
  for (const [mail,name] of [['help@gmail.com',''],['u@other.example','운영자'],['help@gmail.com?cc=a','홍길동'],['help@gmail.com','<script>']]) {
    const unavailable = await (await serviceDocument('iphone-privacy',draft,mail,name)).text();
    assert.match(unavailable,/data-policy="information"/);
    assert.doesNotMatch(unavailable,/data-policy="published"|private@example|<script>|mailto:|시행일/);
  }
  const web = await (await serviceDocument('privacy',draft,'help@gmail.com','공개 담당자')).text();
  assert.match(web,/data-policy="information"/);
  assert.match(web,/href="\/privacy\/iphone"/);
});

test('the iPhone notice and first-use controls distinguish dashboard retention from other logs', async () => {
  const html = await (await serviceDocument('iphone-privacy',null,'help@gmail.com','공개 담당자')).text();
  const app = await readFile('native/iphone/Koretail.swift','utf8');
  const notice = html.replace(/<[^>]+>/g, '');
  for (const text of [notice,app]) {
    assert.match(text,/Workers 진단 로그는 최대 7일/);
    assert.match(text,/보안 이벤트와 보안 분석 화면의 기록은 각각 최대 31일/);
    assert.ok(text.includes('그 밖의 보안 기록'));
    assert.match(text,/약 2개월.{0,25}백업.{0,8}최대 6개월/);
  }
  for (const path of ['observability/pricing/', 'waf/analytics/security-events/', 'waf/analytics/security-analytics/']) {
    assert.ok(html.includes('href="https://developers.cloudflare.com/' + path + '"'), path);
  }
  const help='https://support.google.com/policies/troubleshooter/7575787?hl=ko';
  assert.ok(html.includes('href="'+help+'"') && app.includes(help));
  assert.ok(app.includes('동의 안 하고 오프라인 사용') && app.includes('동의 철회하고 오프라인 사용'));
  assert.match(app,/if connection == \.online && !UserDefaults\.standard\.bool\(forKey: Self\.noticeKey\) \{ connection = nil \}/);
  assert.ok(app.includes('set(next == .online, forKey: Self.noticeKey)'));
  const offline = app.slice(app.indexOf('if showingSaved && action.navigationType == .linkActivated && action.sourceFrame.isMainFrame'), app.indexOf('if BridgePolicy.site(url) {'));
  assert.match(offline,/https:\/\/koretaildata\.com\/privacy\/iphone"\s*\{\s*decisionHandler\(\.cancel\)\s*readLocalNotice\(\)\s*return/);
  assert.match(offline,/if connection != \.online \{\s*decisionHandler\(\.cancel\)/);
  assert.doesNotMatch(offline,/webView\.load\(|openOutside\(/);
  assert.ok(app.indexOf('#selector(readLocalNotice)') > 0 && app.indexOf('#selector(readLocalNotice)') < app.indexOf('#selector(chooseOnline)'));
  const reader = app.slice(app.indexOf('@objc private func readLocalNotice()'),app.indexOf('@objc private func closeLocalNotice()'));
  assert.ok(reader.includes('BridgePolicy.localResource("privacy.txt")'));
  assert.doesNotMatch(reader,/selectConnection|openOutside|URLRequest|WKWebView|preparePage/);
});
