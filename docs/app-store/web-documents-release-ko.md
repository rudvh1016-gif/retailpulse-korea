# 코리테일 지원·개인정보 웹 문서 검수

iPhone 등록 문안의 주소는 `https://koretaildata.com/privacy`와 `https://koretaildata.com/support`입니다. 웹에서는 한국어 ‘더보기’의 이용 통계 아래에 두 링크가 있습니다. 이 변경은 계정이나 로그인 기능, iPhone 배포를 활성화하지 않습니다.

## 무엇을 구분하는가

- 경로는 설정이 없어도 사용 방법과 기기별 삭제 방법을 담은 일반 안내를 반환합니다. 이때 `body[data-policy="information"]`이 표시됩니다. **이 상태는 App Store에 제출할 개인정보처리방침이 아닙니다.** 공개 GitHub 게시판은 민감한 사항이나 개인정보 요청을 받는 경로가 아닙니다.
- 웹·앱에 공개해도 되는 연락처와 확정된 문안이 함께 준비되면 아래 운영 설정을 사용합니다. 문서의 `body[data-policy="published"]`는 형식과 게시 선택이 확인됐다는 신호입니다. 실제 처리 내용과 법적 적정성, 문의 수신 여부는 별도로 확인합니다.
- #641 후보의 `app/privacy/route.ts` 및 `app/support/route.ts`가 같은 경로를 사용합니다. 해당 앱을 통합할 때는 검토용 앱 문서로 리디렉션하지 않습니다. 앱 번들에 넣은 개인정보 안내와 문의 문구는 별도로 검토하고 승인한 내용으로 동기화합니다. 기존 검토용 HTML이 그대로 공개 자산으로 복사되지 않게 합니다.

## GA4 웹 통계 설정

2026-12-15 운영 화면 확인 기준입니다. 이벤트 데이터 2개월, 사용자 데이터 14개월, 새 활동 발생 시 사용자 식별자의 보관 기간 재설정 켜짐, 도시 수준 위치 및 상세 기기 정보 수집 켜짐, 향상된 측정과 Google 신호 데이터 수집 꺼짐을 안내에 반영했습니다. 이 기간은 표준 집계 보고서나 별도 서비스의 보관 기간에 적용되지 않습니다. 설정을 변경할 때는 공개 안내와 단위 테스트도 함께 갱신합니다. [Google 보관 기간 안내](https://support.google.com/analytics/answer/7667196?hl=ko)와 [위치·기기 설정 안내](https://support.google.com/analytics/answer/12017362?hl=ko)를 참고하세요.

## 시행 전에 확인할 사항

1. 실제 Cloudflare 로그·샘플링·보관·삭제·전송 설정과 웹의 GA4 설정 및 쿠키·보관 기간을 확인합니다. 위탁·국외 이전, 가동 중인 서비스의 문의 처리와 권리 행사 절차 등은 운영 자료로 확인합니다. 공개할 업무용 이메일의 수신과 답신을 확인하고 운영자에게 연락처 공개 범위를 확인합니다.
2. #619의 열 가지 문안 필드를 재사용합니다. 해당 설정이 이미 있으면 담당자가 먼저 버전과 적용 범위를 대조합니다. 기존 계정용 방침을 자동 전용하지 않습니다.
3. 검토가 끝난 문서만 Worker의 `KORETAIL_PUBLIC_PRIVACY_POLICY` 운영 설정에 JSON 문자열로 구성합니다. 각 값은 서비스에 실제 공개되는 평문입니다. 문안과 연락처를 코드, 테스트, 이슈나 공개 PR에 적지 않습니다.

| 설정 키 | 내용 |
| --- | --- |
| `publish`, `scope` | 게시 결정 후 JSON 불리언 `true` 및 문자열 `web-iphone` |
| `version`, `effectiveDate` | 공개 버전(영문·숫자·점·하이픈·밑줄), 한국 시각 기준 이미 시행된 날짜(YYYY-MM-DD) |
| `operator`, `email` | 웹과 앱 모두에 승인된 공개 명칭과 수신 가능한 개인정보·지원 업무용 주소 |
| `processing`, `rights` | 항목·목적, 정보주체와 법정대리인의 권리 행사 절차 |
| `retention`, `providers` | 항목별 보관·파기와 제공·위탁 조건 |
| `overseas`, `logs` | 국외 처리의 실제 조건, 접속 기록·쿠키·통계와 선택 방법 |

4. 배포 직후와 앱 제출 직전에 로그인하지 않은 브라우저에서 두 주소를 열고 제목·시행일·문의 수단·기기별 해제와 삭제 안내·모바일 줄바꿈을 확인합니다. 200 응답이나 링크 유무만으로 완료 처리하지 않습니다. 게시 설정이 없거나 잘못된 경우, 문안 또는 실제 문의 경로가 다른 경우 제출하지 않습니다.
5. 앱 심사 지침 [1.5, 2.1, 5.1](https://developer.apple.com/kr/app-store/review/guidelines/)과 [공항 승객예고 사용 안내](https://www.data.go.kr/data/15095066/openapi.do)를 재확인합니다. 출처 링크를 표기해도 원자료 이용 조건 확인이나 필요한 협의가 대체되지 않습니다.

## 재검사

```sh
node --import tsx --test tests/service-documents.test.ts tests/analytics-default.test.ts
npm run typecheck
npm run lint
npm run build
PLAYWRIGHT_PRODUCTION_SERVER=true npm run test:e2e -- e2e/service-documents.spec.ts
```
