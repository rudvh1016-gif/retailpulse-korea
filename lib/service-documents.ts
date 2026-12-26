/** Anonymous documents for the website and iPhone app. No client runtime, GA or D1. */
type Page = 'privacy' | 'support' | 'iphone-privacy';
const fields = ['version', 'effectiveDate', 'operator', 'email', 'processing', 'rights',
  'retention', 'providers', 'overseas', 'logs'] as const;
type Policy = Record<(typeof fields)[number], string>;

// Both publication paths accept a single plain mailbox. Reject query strings,
// multiple recipients and line breaks rather than normalizing them.
function isMailbox(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 254 || /[\r\n]/.test(value)) return false;
  const [local, domain, ...extra] = value.split('@');
  return extra.length === 0 && local.length <= 64 && !local.includes('..')
    && !local.startsWith('.') && !local.endsWith('.') && /^[A-Za-z0-9._+-]+$/.test(local)
    && !!domain && domain.includes('.') && domain.split('.').every(label =>
      /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label));
}

// Reuse the public fields from #619. An account-only or unapproved record must
// never publish a personal contact on these separate web + app routes.
function approvedPolicy(raw: unknown): Policy | null {
  if (typeof raw !== 'string' || raw.length > 20_000) return null;
  try {
    const data = JSON.parse(raw);
    if (data?.publish !== true || data?.scope !== 'web-iphone') return null;
    if (fields.some(key => typeof data[key] !== 'string' || !data[key].trim()
      || /\[(?:공개 전[^\]]*|[^\]]*확인 필요)\]/u.test(data[key]))) return null;
    // Publishing is always a separate decision. Never render draft transfer placeholders.
    if (fields.some(key => /확정하지\s*못|미확정|미확인|미정(?:$|[\s\]])|확인\s*(?:중|필요)|검토\s*(?:중|필요)|추후\s*(?:기재|확정)|\b(?:TBD|TODO|FIXME)\b/iu.test(data[key]))) return null;
    if (data.operator.length > 100 || !/^[A-Za-z0-9._-]{1,80}$/.test(data.version)
      || !isMailbox(data.email)
      || !/^\d{4}-\d{2}-\d{2}$/.test(data.effectiveDate)
      || new Date(data.effectiveDate + 'T00:00:00Z').toISOString().slice(0, 10) !== data.effectiveDate
      || Date.parse(data.effectiveDate + 'T00:00:00+09:00') > Date.now()) return null;
    return Object.fromEntries(fields.map(key => [key, escapeText(data[key])])) as Policy;
  } catch {
    return null;
  }
}

function escapeText(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

async function publicationRecord() {
  try {
    const { env } = await import('cloudflare:workers');
    return {
      policy: 'KORETAIL_PUBLIC_PRIVACY_POLICY' in env ? env.KORETAIL_PUBLIC_PRIVACY_POLICY : undefined,
      operator: 'KORETAIL_PUBLIC_SUPPORT_OPERATOR' in env ? env.KORETAIL_PUBLIC_SUPPORT_OPERATOR : undefined,
      support: 'KORETAIL_PUBLIC_SUPPORT_EMAIL' in env ? env.KORETAIL_PUBLIC_SUPPORT_EMAIL : undefined,
    };
  } catch {
    // A local build has no production settings.
    return { policy: undefined, support: undefined };
  }
}

function contact(policy: Policy | null, email: string | null, operator: string) {
  return email
    ? `<h2>문의 및 개인정보 요청</h2>
<p>${operator ? '운영자 ' + operator + ' · ' : '코리테일 문의 · '}<a href="mailto:${email}">${email}</a></p>
${policy ? '' : '<p>문의에 답하기 위해 보내신 이메일 주소와 내용을 확인합니다. 처리가 끝나면 문의 메일과 함께 보낸 파일, 답변을 지체 없이 삭제합니다. 운영자가 관리하는 받은 편지함과 보낸 편지함, 휴지통까지 직접 정리합니다. 다른 법령에 따라 보관해야 할 때는 해당 기간 동안 별도로 보관합니다.</p>'}
<p>오류가 난 화면 이름과 발생한 순서만 적어 주세요. 고객 정보, 여권, 항공권, 근무표나 백업 파일은 보내지 마세요.</p>
<p>열람·정정·삭제 및 처리 정지는 위 메일로 요청하세요. 개인 자료를 공개 게시판에 남기지 마세요.</p>`
    : `<h2>개인정보 문의</h2>
<p>개인정보 문의를 받을 비공개 연락처는 아직 이 페이지에 표시되지 않습니다. 공개 오류 게시판에 개인정보나 권리 행사에 필요한 자료를 올리지 마세요.</p>`;
}

function deviceStorage() {
  return `<h2>웹 출국장 알림</h2>
<p>홈 화면에 설치한 웹앱이나 지원되는 Android 브라우저에서 출국장 알림을 신청하면 기기의 푸시 구독 주소와 전송용 키, 선택한 터미널, 발송 상태를 Cloudflare에 저장합니다. 알림 전달에는 기기의 Apple·Google·Mozilla 푸시 서비스가 사용됩니다. 홈의 출국장 대기 알림에서 끄면 등록을 삭제합니다. 마지막 신청 또는 갱신 후 90일이 지나면 발송을 중단하고 다음 정리 시 삭제합니다. 앱을 지우기 전 알림을 해제하세요. 알림을 신청하지 않아도 대기시간을 조회할 수 있습니다.</p>
<p>알림 설정 요청이 짧은 시간에 집중되는 것을 막기 위해 IP 주소로 만든 값을 서버 메모리에서 1분 단위로 사용합니다. 구독 목록에 이 값을 저장하지 않습니다. 시간이 지난 값은 다음 요청이나 정기 점검 때 삭제합니다.</p>
<h2>iPhone 근무 앱</h2>
<p><a href="/privacy/iphone">iPhone 앱 개인정보처리방침</a></p>
${iphoneStorage()}`;
}

function iphoneStorage() {
  return `
<p>iPhone 앱은 Google Analytics로 이용 통계를 보내지 않습니다. Safari와 앱은 저장 공간이 서로 달라 웹의 통계 설정은 앱에 적용되지 않습니다.</p>
<p>근무 설정과 인계·본사 보고 양식은 기기에 저장합니다. 근무 브리핑에서 지울 양식을 고르고 ‘이 양식 삭제’ 후 ‘모두 삭제’를 누르면 그 양식과 날짜별 내용이 삭제됩니다. 기기에 저장한 공개 예보는 한국 시간으로 당일에만 보여 줍니다.</p>
<p>앱에서 여행 기록을 쓰면 메모와 직접 선택하거나 촬영한 사진은 기기에만 저장됩니다. 사진과 메모를 코리테일 서버에 보내지 않습니다. 여행 기록 상세에서 ‘기록 삭제’나 ‘사진 제거’를 선택할 수 있습니다. ‘변경 마치기’를 확인하거나 페이지를 닫으면 실행 취소용 사본도 사라집니다.</p>
<p>앱에 저장된 자료 전체를 지우려면 필요한 자료를 먼저 별도로 보관하세요. 이 버전은 앱 안에 ‘기기 데이터 초기화’ 버튼이 없습니다. 설정 → 일반 → iPhone 저장 공간에서 코리테일을 선택하고 ‘앱 삭제’를 누르면 앱도 함께 삭제됩니다. ‘앱 정리하기’는 문서와 데이터를 남깁니다. 다른 앱에 저장하거나 공유한 사본은 별도로 삭제하세요. <a href="https://support.apple.com/ko-kr/108429">Apple 저장 공간 안내</a></p>`;
}

// The app has no GA, web push, or account. Its notice is independent of the
// opt-in website policy. Do not render an operator or email from a draft.
function iphoneDocument(operator: string, email: string) {
  return `<p>최초 시행일 2026년 12월 25일 · 버전 1.1</p>
<p>이번 개정에서는 진단 기록과 보안 화면의 보관 기간을 구분하고 Google 개인정보 보호 고객센터를 안내합니다.</p>
<p>이 방침은 코리테일 iPhone 앱과 앱 안의 코리테일 화면에 적용됩니다. 회원 가입이나 로그인은 필요하지 않습니다. 브라우저에서 직접 여는 <a href="/privacy">웹사이트의 개인정보 처리 안내</a>는 별도로 제공합니다.</p>
<h2>기기에서만 사용하는 정보</h2>
<p>근무 터미널·시간과 업무 설정, 인계·보고 양식, 여행 기록의 날짜·메모·사진을 앱 저장 공간에서 관리합니다. 인계 문구와 여행 기록의 메모·사진은 코리테일 서버로 보내지 않습니다. 여행 기록에 사진을 추가할 때만 직접 사진을 선택하거나 카메라를 사용할 수 있습니다. 촬영을 거부해도 공항 조회와 근무 브리핑을 이용할 수 있습니다.</p>
${iphoneStorage()}
<p>앱은 온라인 연결 선택을 이 기기에 저장합니다. 저장된 설정과 양식은 바꾸거나 삭제할 때까지 남습니다. 공개 예보와 면세환율은 다시 조회할 때 갱신하며, 오늘 자료와 적용일이 다른 환율을 구분합니다. 공유·내보내기는 사용자가 선택한 앱이나 저장 위치로 사본을 전달합니다.</p>
<h2 id="connection">온라인 조회와 국외 이전</h2>
<p>앱에서 온라인 이용에 동의하면 실시간 공항 자료, 환승 예고와 면세환율 등을 불러옵니다. 접속 시마다 IP 주소, 요청 시각과 경로, 조회 날짜와 매장·시설 검색어 등 요청 조건, 기기·브라우저 관련 통신 정보를 HTTPS로 전송합니다. 화면과 자료 전송, 부정 접속 방지, 장애 대응에 필요한 정보입니다.</p>
<p>위탁받는 곳은 Cloudflare, Inc.입니다. 개인정보 연락처는 privacyquestions@cloudflare.com입니다. <a href="https://www.cloudflare.com/trust-hub/south-korea-pipa/">한국 이용자 안내</a>에 따르면 접속 메타데이터는 미국과 유럽에서 처리됩니다. 유럽에는 룩셈부르크 등 처리 거점이 있으며 접속 위치에 따라 <a href="https://www.cloudflare.com/network/">전 세계 전송망</a>을 사용합니다. 특정 국가에만 저장되도록 제한하는 서비스는 아닙니다.</p>
<p>서비스 설정에서 자동 호출 로그는 끄고 진단 기록에서는 주소의 조회 문자열을 가립니다. Cloudflare 무료 요금제에서 <a href="https://developers.cloudflare.com/observability/pricing/">Workers 진단 로그</a>는 최대 7일, <a href="https://developers.cloudflare.com/waf/analytics/security-events/">보안 이벤트</a>와 <a href="https://developers.cloudflare.com/waf/analytics/security-analytics/">보안 분석</a> 화면의 기록은 각각 최대 31일 동안 보관됩니다. 그 밖의 보안 기록은 Cloudflare가 전송과 보안에 필요한 기간 동안 처리합니다. 위탁 데이터의 삭제와 반환에는 <a href="https://www.cloudflare.com/cloudflare-customer-dpa/">데이터 처리 조건</a>이 적용됩니다.</p>
<p>국외 이전은 개인정보 보호법 제28조의8 제1항 제1호에 따른 별도 동의를 근거로 합니다. 첫 연결 전에 거부하거나 앱의 ‘더보기 → 온라인 연결 설정’에서 동의 철회를 선택할 수 있습니다. 이후 온라인 조회를 중단하며 기존 저장본과 기기 내 기능은 계속 이용할 수 있습니다. 기기에 당일 자료가 없으면 새로 연결하기 전까지 예보가 표시되지 않습니다.</p>
<h2>메일로 문의할 때</h2>
<p>문의는 선택 사항입니다. 문의 링크를 누르고 별도 동의 후 메일 앱에서 직접 보내는 경우에만 발신 주소와 표시 이름, 문의 내용 및 직접 함께 보낸 파일을 받습니다. 메일 앱을 여는 것만으로 전송되지 않습니다. 문의를 보내지 않아도 앱을 쓸 수 있습니다.</p>
<p>문의 접수와 회신을 위해 Google LLC의 Gmail을 사용합니다. 메일을 보내거나 답장을 받을 때 인터넷을 통해 미국·대만·싱가포르·아일랜드·네덜란드·덴마크·핀란드 등 <a href="https://datacenters.google/locations/">Google 데이터센터가 있는 국가</a>에서 처리될 수 있습니다. 이 목록은 운영 중인 시설의 예시이며 모든 메일이 이 국가 전부로 전송되는 것은 아닙니다. 국외 이전의 근거는 위와 같은 별도 동의입니다. <a href="https://support.google.com/policies/troubleshooter/7575787?hl=ko">Google 개인정보 보호 고객센터</a>를 이용할 수 있습니다.</p>
<p>문의가 끝나면 운영자 메일함의 수신·발신 메일과 함께 보낸 파일은 휴지통에서도 지체 없이 삭제합니다. 법령에 따른 보관 의무가 있으면 필요한 범위에서 해당 기간 동안 별도로 보관합니다. <a href="https://policies.google.com/technologies/retention?hl=ko">Google의 삭제 절차</a>는 일반적으로 약 2개월이며 별도 백업에는 최대 6개월간 남을 수 있습니다.</p>
<h2>이용자 권리와 보호 조치</h2>
<p>이용자와 법정대리인은 열람, 정정, 삭제, 처리 정지 및 동의 철회를 아래 연락처로 요청할 수 있습니다. 필요한 경우 본인 또는 대리인 확인에 필요한 최소 정보를 요청하고 처리 결과를 안내합니다. 기기에만 저장된 기록은 운영자가 열람하거나 대신 삭제할 수 없습니다.</p>
<p>앱은 광고 추적과 웹 푸시를 사용하지 않습니다. 개인정보를 판매하거나 제3자의 독자적인 마케팅에 제공하지 않습니다. HTTPS로 통신하고 자료 열람을 필요한 범위로 제한합니다. 외부 사이트에 직접 접속하거나 다른 앱을 선택하면 해당 서비스의 방침이 적용됩니다.</p>
<h2>개인정보 보호 담당자와 문의처</h2>
<p>운영자 ${operator} · <a href="mailto:${email}">${email}</a></p>
<p>오류가 발생한 화면과 순서만 적어 주세요. 고객 정보, 여권, 근무표 또는 전체 백업 파일을 보내지 마세요. 침해 상담은 개인정보침해신고센터 118, 조정 신청은 1833-6972를 이용할 수 있습니다.</p>
<p>방침이 바뀌면 이 페이지에서 변경 내용과 시행일을 안내하고, 별도 동의가 필요한 내용은 적용하기 전에 다시 선택할 수 있도록 합니다.</p>`;
}

function interimTransfers(email: string | null) {
  const gmail = email?.toLowerCase().endsWith('@gmail.com');
  return `<h2>국외 처리와 선택 방법</h2>
<p><a href="https://www.cloudflare.com/trust-hub/south-korea-pipa/">Cloudflare 한국 이용자 안내</a>에 따르면 접속에 관한 정보는 미국과 유럽에서 처리됩니다. Google도 여러 국가의 서버를 사용합니다. 서비스별 국외 이전 국가와 적용 근거는 아직 모두 확정하지 못했습니다.</p>
<p>화면을 열 때 Cloudflare가 사이트 제공과 보안을 위해 요청 주소와 IP 주소 등 통신 정보를 처리합니다. 이 연결을 차단하면 실시간 자료를 불러올 수 없습니다. Workers의 자동 호출 로그는 사용하지 않습니다. 오류 확인용 <a href="https://developers.cloudflare.com/workers/observability/logs/workers-logs/#limits">Workers 진단 기록</a>은 최대 7일간 보관됩니다. 이 기간은 Cloudflare 전체 보안 기록에는 적용되지 않습니다. Cloudflare의 개인정보 관련 연락처는 privacyquestions@cloudflare.com입니다.</p>
<p>Google Analytics를 통한 선택적 이용 통계는 <a href="/ko/more#analytics-consent-title">더보기에서 거부</a>해도 공항 자료와 브리핑을 사용할 수 있습니다. 통계 설정은 서비스 제공에 필요한 연결에는 영향을 주지 않습니다.</p>
${gmail ? '<p>직접 이메일을 보내면 Gmail에서 발신 주소와 문의 내용, 함께 보낸 파일을 처리합니다. 메일을 보내지 않아도 서비스는 이용할 수 있으며 이메일로 답변을 받으려면 발신 주소가 필요합니다. 문의는 선택 사항입니다. 문의가 끝나면 받은 편지함과 보낸 편지함의 사본, 휴지통까지 삭제 대상에 포함합니다. 고객이나 동료의 개인정보는 보내지 마세요.</p>' : ''}
<p>이용자와 법정대리인은 문의처로 처리 내역 열람, 정정, 삭제, 처리 정지 또는 동의 철회를 요청할 수 있습니다. 본인 확인에 필요한 최소 정보만 별도로 안내합니다.</p>
<p><a href="https://www.cloudflare.com/privacypolicy/">Cloudflare 개인정보 안내</a> · <a href="https://policies.google.com/privacy?hl=ko">Google 개인정보 안내</a></p>`;
}

function privacy(policy: Policy | null, email: string | null, operator: string) {
  return `${policy ? `<p>시행일 ${policy.effectiveDate} · 버전 ${policy.version}</p>
<h2>처리 항목과 목적</h2><p>${policy.processing}</p>
<h2>보관 기간과 파기</h2><p>${policy.retention}</p>
<h2>제공과 위탁</h2><p>${policy.providers}</p>
<h2>국외 이전</h2><p>${policy.overseas}</p>
<h2>접속 기록과 통계</h2><p>${policy.logs}</p>
<h2>이용자의 권리와 행사 방법</h2><p>${policy.rights}</p>`
    : '<p>웹사이트의 정보 처리 방식과 설정 방법을 안내합니다. 웹사이트의 최종 방침은 아직 이 페이지에 게시되지 않았습니다. iPhone 근무 앱은 별도 방침을 적용합니다.</p>'}
<p><a href="/android/privacy.html">코리테일 Android 앱 개인정보처리방침 및 테스트 문의</a></p>
<h2>웹에서 저장하는 정보</h2>
<p>근무지와 근무시간, 업종, 언어, 최근 확인 내역과 통계 선택은 사용 중인 브라우저에 저장됩니다. 여행 기록을 사용하면 메모와 사진도 이 브라우저에 저장됩니다. 브라우저나 기기를 바꾸면 이전 기록이 보이지 않을 수 있습니다.</p>
<p><a href="/ko/travel-records">여행 기록</a>에서 개별 기록과 사진을 삭제할 수 있습니다. 모든 설정을 지우려면 먼저 필요한 기록을 백업한 뒤 브라우저에서 이 사이트의 쿠키와 저장 데이터를 삭제하세요. 내려받은 백업 파일은 따로 삭제해야 합니다.</p>
<p>한국어 근무 브리핑에서 인계문 또는 본사 보고를 저장하면 해당 양식과 날짜·구역별 내용이 이 브라우저에 남습니다. 입력한 문구를 서버나 통계에 보내지 않습니다. 각 양식에서 ‘이 양식 삭제’를 선택하면 해당 기록이 함께 지워집니다. 직접 공유하거나 복사한 자료는 별도로 관리해 주세요.</p>
<h2>웹의 선택적 이용 통계</h2>
<p>통계를 사용하면 Google Analytics로 서비스 이용 현황을 확인합니다. 쿠키와 브라우저 식별자가 사용될 수 있습니다. 방문, 공개 페이지 조회, 기능 사용과 재방문을 집계해 화면을 개선합니다. 기능별로 화면을 연 횟수와 표시 시간, 터미널 변경이나 검색 시작 같은 동작을 집계합니다. 선택한 날짜와 검색 내용은 보내지 않습니다. 유입 경로와 근무 브리핑 통계를 직접 선택한 경우에만 링크 종류, 검색 출처 분류, 근무 브리핑 표시 시간과 결과 노출과 저장·공유 동작을 집계합니다. 이용 목적을 알아보기 위한 판매사원 응답은 직접 선택할 때만 보냅니다. 이 선택은 한국어 더보기에서 끌 수 있습니다. 검색어나 근무시간, 고객 정보는 통계 항목으로 보내지 않습니다.</p>
<h2>웹 통계 수집과 보관</h2>
<p>2026년 12월 15일에 확인한 Google Analytics 4 설정입니다. 통계를 사용하면 도시 수준의 위치와 기기 모델 등 세부 기기 정보를 수집합니다. 향상된 측정과 Google 신호 데이터 수집은 사용하지 않습니다.</p>
<p>이벤트 데이터 보관 기간은 2개월, 사용자 데이터 보관 기간은 14개월입니다. 새 활동이 발생하면 그 시점부터 사용자 식별자의 보관 기간을 다시 계산합니다. 이 기간 설정은 표준 집계 보고서에는 적용되지 않습니다.</p>
<h2>웹 통계 설정 변경</h2>
<p>통계는 기본으로 사용합니다. 유럽 등 일부 시간대를 사용하거나 시간대를 확인할 수 없을 때, 브라우저에서 GPC 또는 DNT 신호가 확인될 때는 직접 선택해야 사용합니다. 직접 선택한 설정이 우선합니다.</p>
<p><a href="/ko/more#analytics-consent-title">더보기에서 선택적 이용 통계 변경</a></p>
<p>끄면 새로운 Google Analytics 이용 통계 전송을 중단합니다. 브라우저 저장이 차단되면 이 선택은 현재 탭에서만 적용됩니다. 끄기 전에 보낸 자료는 이 설정으로 삭제되지 않습니다. 사이트 저장 데이터를 삭제하면 통계 선택도 초기화됩니다.</p>
${deviceStorage()}
<h2>자료 요청과 외부 서비스</h2>
<p>자료를 읽을 때 조회 날짜와 같은 요청 조건, IP 주소 등 통신 정보가 처리될 수 있습니다. 서비스 제공과 오류 확인에 Cloudflare를 이용합니다. 웹에서는 Cloudflare의 방문 통계가 별도로 처리될 수 있습니다.</p>
${policy ? '' : interimTransfers(email)}
<p>웹의 브리핑 공유 문구에는 근무시간과 구역 등이 들어갈 수 있습니다. 보내기 전에 내용을 확인하세요. 공유한 자료는 받는 사람과 선택한 서비스에 남을 수 있습니다. 외부 링크를 열면 해당 사이트의 방침이 적용됩니다.</p>
${contact(policy, email, operator)}`;
}

function support(policy: Policy | null, email: string | null, operator: string) {
  return `<h2>근무시간으로 조회하기</h2>
<p>모바일 웹과 iPhone 앱의 <a href="/ko?insight=briefing">내 근무 브리핑</a>에서 터미널과 근무시간을 선택하세요.</p>
<p>시간대만 지우려면 ‘설정 변경’에서 저장한 시간대를 선택하고 시간 삭제를 누르세요. 현재 근무 조건은 유지됩니다. 웹의 전체 초기화는 필요한 여행 기록을 백업한 뒤 브라우저에서 이 사이트의 저장 데이터를 지우세요.</p>
${deviceStorage()}
<h2>예보와 자료 시각 확인하기</h2>
<p>‘예상 최다 시간’은 출국장을 이용할 것으로 예상되는 사람이 가장 많은 한 시간입니다. 이때 줄이 가장 길거나 대기시간이 가장 길다는 뜻은 아닙니다. ‘공항현황’에서 출국장별 대기시간과 관측 시각을 확인하세요. 탑승동은 T1과 같은 출국장 예보를 사용합니다.</p>
<p>‘국가별 흐름’의 목적지는 승객의 국적과 다릅니다. 출발 예정편 수는 매장 방문객 수나 매출을 뜻하지 않습니다.</p>
<p>자료가 비어 있으면 선택한 날짜와 인터넷 연결을 확인하고 새로고침하세요. 연결이 끊긴 경우 앱에서 저장된 예보가 보일 수 있습니다. 표시된 수집 시각을 확인하세요.</p>
<h2>공공자료 출처</h2>
<p>코리테일은 인천국제공항공사와 별도로 운영됩니다. 공사에서 제공하는 자료를 시간과 구역에 따라 정리합니다. 최종 운항 정보는 항공사와 공항 안내를 확인하세요.</p>
<ul><li><a href="https://www.data.go.kr/data/15095066/openapi.do">인천국제공항공사 승객예고</a></li>
<li><a href="https://www.data.go.kr/data/15140153/openapi.do">항공편 운항 정보</a></li>
<li><a href="https://www.data.go.kr/data/15148225/openapi.do">T1 출국장 혼잡도</a></li>
<li><a href="https://www.data.go.kr/data/15161098/openapi.do">T2 출국장 혼잡도</a></li>
<li><a href="https://www.data.go.kr/data/15059455/openapi.do">기상청 항공기상전문 · 인천공항 관측</a></li>
<li><a href="https://www.data.go.kr/data/15084084/openapi.do">기상청 단기예보</a> · 공공누리 제1유형</li></ul>
<p>날씨 옆에 예보 표시가 있으면 인천공항 주변의 해당 시간대 예측값입니다. 기상청 자료에서 기온과 하늘 상태를 골라 숫자와 아이콘으로 표시합니다.</p>
<h2>환승 예고 기준</h2>
<p><a href="https://www.airport.kr/ap_ko/883/subview.do">인천국제공항공사 환승 예고</a>는 도착 기준으로 환승 보안검색을 받을 것으로 예상되는 인원입니다. ‘환승 포함’은 같은 날짜의 출국장 예보와 환승 예고를 더한 참고값으로 실제 출국 인원과 다릅니다.</p>
<h2>면세환율 기준</h2>
<p>모바일 웹과 iPhone 앱에서 신라인터넷면세점의 미국 달러 기준 환율을 표시합니다. 화면 상단에서 면세환율을 누르면 적용일과 출처가 보입니다. 다른 면세점이나 오프라인 매장의 결제 환율은 다를 수 있습니다.</p>
${contact(policy, email, operator)}
<h2>일반 오류 제보</h2>
<p>GitHub 계정이 있으면 화면 이름과 오류가 발생한 순서를 공개로 제보할 수 있습니다. 누구나 글을 볼 수 있습니다. 이름, 연락처, 근무표, 여권·항공권, 고객 정보, 화면 사진이나 백업 파일은 올리지 마세요.</p>
<a href="https://github.com/rudvh1016-gif/retailpulse-korea/issues" rel="noreferrer">공개 오류 게시판 열기</a>`;
}

export async function serviceDocument(page: Page, raw?: unknown, mailbox?: unknown, publicOperator?: unknown): Promise<Response> {
  const record = raw === undefined && mailbox === undefined && publicOperator === undefined
    ? await publicationRecord()
    : { policy: raw, support: mailbox, operator: publicOperator };
  const iphone = page === 'iphone-privacy';
  const policy = iphone ? null : approvedPolicy(record.policy);
  // A standalone mailbox can never enable the policy, operator name, or draft fields.
  const email = policy?.email ?? (isMailbox(record.support) ? record.support : null);
  const operator = policy?.operator ?? (typeof record.operator === 'string' &&
    /^[\uAC00-\uD7A3A-Za-z][\uAC00-\uD7A3A-Za-z .-]{0,99}$/.test(record.operator) ? escapeText(record.operator.trim()) : '');
  const privacyTitle = policy ? '개인정보처리방침' : '개인정보 처리 안내';
  // Use only the operator and mailbox already approved for public support.
  // The website's optional analytics / push policy must never replace the app notice.
  const iphoneReady = iphone && !!operator && !!email && email.toLowerCase().endsWith('@gmail.com')
    && Date.now() >= Date.parse('2026-12-25T00:00:00+09:00');
  const title = iphone ? (iphoneReady ? 'iPhone 앱 개인정보처리방침' : 'iPhone 앱 개인정보 처리 안내')
    : page === 'support' ? '도움말 및 문의' : privacyTitle;
  const content = iphone
    ? (iphoneReady && email ? iphoneDocument(operator,email) : '<p>운영자와 문의처를 불러올 수 없습니다. 잠시 후 다시 열어 주세요.</p>' + iphoneStorage())
    : page === 'privacy' ? privacy(policy,email,operator) : support(policy,email,operator);
  const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${title} · KORETAIL</title>
<style>
@font-face{font-family:Koretail;src:url("/fonts/koretail-sans-variable.woff2?v=8a8517c9e1a9") format("woff2");font-weight:45 920;font-display:swap}
body{margin:auto;max-width:42rem;padding:max(1rem,env(safe-area-inset-top)) max(1rem,env(safe-area-inset-right)) max(2rem,env(safe-area-inset-bottom)) max(1rem,env(safe-area-inset-left));background:white;color:#111;font:1rem/1.65 Koretail,system-ui,sans-serif;word-break:keep-all;overflow-wrap:anywhere}
header,footer{display:flex;flex-wrap:wrap;gap:1rem;align-items:center}
header{border-bottom:1px solid #e5e5e5}footer{border-top:1px solid #e5e5e5;margin-top:2rem}
a{display:inline-block;min-height:44px;line-height:1.6;box-sizing:border-box;padding:.6rem 0;color:#334d78;text-underline-offset:.2em;max-width:100%}
a:focus-visible{outline:2px solid #334d78;outline-offset:2px}
h1{font-size:1.75rem;line-height:1.3}h2{font-size:1.15rem;margin:1.6rem 0 .35rem}
p{margin:.4rem 0;white-space:pre-line}ul{padding-left:1.2rem}
</style></head>
<body data-policy="${policy || iphoneReady ? 'published' : 'information'}" data-contact="${iphone ? (iphoneReady ? 'available' : 'unavailable') : (email ? 'available' : 'unavailable')}"${iphone ? ' data-scope="iphone"' : ''}>
<header><a href="/ko"><strong>KORETAIL</strong></a><a href="#content">본문으로</a></header>
<main id="content"><h1>${title}</h1>${content}</main>
<footer><a href="/ko">한눈에</a>${page !== 'support' ? '<a href="/support">도움말 및 문의</a>' : `<a href="/privacy">${privacyTitle}</a>`}</footer>
</body></html>`;
  return new Response(html, { headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Language': 'ko',
    // Keep these static documents script-free at the edge as well as at origin.
    'Cache-Control': 'no-store, no-transform',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  }});
}
