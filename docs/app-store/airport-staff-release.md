# 코리테일 공항 근무 앱 심사 준비

이 문서는 공항 근무자용 iPhone 및 Android 후보에 적용합니다. 기존 여행 기록 앱의 서명, 설명, 개인정보 응답과 화면 이미지를 전용하지 않습니다. 웹 배포와 앱 스토어 등록은 별도 절차입니다.

## 등록 문안 초안

- 앱 이름은 ‘코리테일 KORETAIL’로 제안합니다
- App Store 부제는 ‘인천공항 근무 브리핑과 교대 체크’입니다
- Google Play 짧은 설명은 ‘출발편과 출국장 예보를 확인하고, 구역과 근무조별로 남은 일을 정리해 다음 조에 전달하세요.’입니다
- iOS 기본 카테고리는 비즈니스, Play 후보 카테고리는 비즈니스입니다
- 검색어 후보는 인천공항,출국장,교대,인계,출발편,탑승구,예상승객,면세점입니다

### 상세 설명

코리테일은 정부나 인천국제공항공사를 대표하지 않는 민간 서비스입니다.

인천공항에서 일하는 분을 위한 근무 도구입니다. 출발편이 몰리는 시간을 미리 보고, 근무 중에 확인한 일과 다음 조에 남길 일을 구분할 수 있습니다.

근무 전
터미널과 근무시간을 고르면 출발 예정편을 확인할 수 있습니다. 출국장 예상 승객과 대기 시간을 보고 매장 준비 순서를 정하세요.

근무 중
편명과 목적지로 탑승구를 찾고 오픈·미들·마감에 맞춰 준비할 일을 체크하세요. T1·탑승동·T2의 체크는 구역과 근무조별로 기기에 저장됩니다.

교대할 때
남은 일에 특이사항을 덧붙이고 공유할 앱과 받는 사람을 고르세요. 인터넷이 없어도 체크하고 인계 문구를 만들 수 있습니다. 체크는 한국 시간 자정에 초기화됩니다.

온라인 공항 자료를 조회하려면 인터넷 연결이 필요합니다. Android에서는 브라우저가 열립니다. 예보와 실제 상황은 다를 수 있습니다. 최종 운항 정보는 항공사와 공항 안내를 확인하세요.

공공데이터포털 인천국제공항공사 제공 자료

승객 예고 https://www.data.go.kr/data/15095066/openapi.do

항공편 운항 정보 https://www.data.go.kr/data/15140153/openapi.do

T1 출국장 혼잡도 https://www.data.go.kr/data/15148225/openapi.do

T2 출국장 혼잡도 https://www.data.go.kr/data/15161098/openapi.do

## 심사 메모와 기기 확인 순서

1. 계정, 매장 코드, 위치 권한 없이 실행합니다. iPhone은 상단 ‘근무 체크’를 누르고 Android는 첫 화면에서 시작합니다.
2. 비행기 모드로 T2와 마감을 고르고 두 항목을 체크합니다. T1으로 전환하면 선택이 분리됩니다. 종료 후 다시 열어 T2 마감의 두 항목이 유지되는지 확인합니다.
3. iPhone은 근무 체크에서 메모를 적고 ‘인계 미리보기’를 확인한 뒤 ‘인계 내용 공유’를 누릅니다. Android는 ‘인계 내용 공유’에서 미리보기를 보고 특이사항을 적은 후 ‘공유창 열기’를 누릅니다. 완료 개수와 남은 두 항목, 메모를 확인한 뒤 취소합니다. 수신자가 지정되지 않으며 자동 발송되지 않습니다. 선택한 조 초기화는 확인 후 이 구역과 조만 지웁니다.
4. 온라인에서 iPhone은 체크 화면을 닫고 Android는 내 근무 브리핑을 누릅니다. 한눈에, 공항현황, 국가별 흐름, 미리 준비, 더보기를 확인합니다. iPhone의 기간 비교와 파일 내보내기, Android의 브라우저 복귀도 확인합니다.
5. 한국 시간 자정, 해외 시간대, 저장본 없는 첫 실행, 서버 지연·실패, 글자 확대, VoiceOver·TalkBack, 작은 화면과 화면 잘림, 제스처 탐색을 실제 기기에서도 검사합니다. 오프라인 iPhone 예보는 당일 저장 시각이 있는 경우만 사용합니다. Android 앱은 오프라인 예보를 제공하지 않습니다.
6. 지원 및 개인정보 링크는 로그인 없이 [도움말](https://koretaildata.com/support)과 [개인정보 안내](https://koretaildata.com/privacy)로 연결됩니다.

## 제출을 막는 조건

- 두 콘솔의 등록 소유자, 영구 식별자, 이전 버전·빌드 번호와 상표·공공자료 이용 권한을 먼저 확인합니다. 후보 식별자와 테스트 서명으로 업로드하지 않습니다.
- [공개 문서 절차](web-documents-release-ko.md)에 따라 운영자와 수신 가능한 공개 문의 메일, 실제 보관 기간, 처리 위탁·국외 이전·로그, 권리 행사 절차, 시행일과 버전을 확정합니다. 두 앱까지 검토한 승인본에 한해서만 scope를 web-iphone-android로 합니다. web-iphone은 종전 범위로 유지합니다. 실제 주소, 키, 서명 파일은 저장소나 로그에 올리지 않습니다.
- python3 native/check_submission.py는 공개 주소, 방침 범위와 식별자 형식의 선행 검사입니다. 실패하면 제출을 보류합니다. 통과해도 콘솔 등록, 법적 검토, 서명, 심사 통과를 뜻하지 않습니다.
- 두 앱의 체크는 기기에 저장됩니다. 특이사항은 체크 화면(iPhone)이나 미리보기(Android)를 닫으면 지워집니다. 선택한 공유 대상에만 전달됩니다. iPhone은 ‘앱 데이터 모두 지우기’, Android는 앱 저장공간 삭제 및 별도 브라우저 설정을 확인합니다. iOS의 UserDefaults 사용 목적은 CA92.1입니다. 웹과 앱 브라우저는 별도 점검합니다. IP 및 접속기록, 방문 통계 기본값과 동의, 위탁사, 이용자가 입력한 보고 문구, 쿠키, 운영체제 백업과 외부 공유를 실제 트래픽 및 계약과 대조해 App Privacy와 Data safety 응답을 확정합니다. 일괄 ‘수집 없음’ 응답을 하지 않습니다.
- [Apple 제출 요건](https://developer.apple.com/support/upcoming-requirements/)에 맞춰 Xcode 26 이상과 iOS 26 이상 SDK로 빌드합니다. [심사 지침 4.2](https://developer.apple.com/app-store/review/guidelines/#minimum-functionality)의 기기 기능은 오프라인 근무 체크와 인계로 확인합니다. 배포용 프로파일·서명, 암호화 수출 규정, 연령 등급, 개인정보 응답, 지원 URL과 심사 연락처를 확인합니다. Xcode Archive 검증 후 TestFlight에서 실제 계정의 동일 빌드로 재검사합니다.
- [Play 대상 API](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en)는 36으로 설정했습니다. Play App Signing과 등록된 업로드 키 지문을 확인한 뒤 서명한 AAB를 내부 테스트로 올립니다. API 26 이상 실기기에서 검사하고 사전 출시 보고서와 접근성, 정부 정보 출처 및 비공식 서비스 표시, 광고·콘텐츠 등급·대상 연령·앱 액세스·데이터 보안 응답을 확인합니다.
- [신규 개인 계정 테스트](https://support.google.com/googleplay/android-developer/answer/14151465?hl=en)는 2023/11/13 이후 개설된 해당 개인 계정에 적용됩니다. 최소 12명이 비공개 테스트에 14일 연속 참여한 뒤 프로덕션 액세스를 신청합니다. 콘솔의 실제 대상 여부와 승인 상태를 확인합니다.
- 실제 제출 빌드에서 한국어 화면을 새로 캡처합니다. iPhone에서는 근무 체크, 근무 브리핑, 출국장 예보를 담습니다. Play에서는 앱 내부의 근무 체크, 완료 상태와 구역 전환을 담아 알파 없는 RGB 24비트 PNG로 두 장 이상 제출합니다. 특이사항 입력창의 화면 캡처 보호는 유지합니다. 외부 브라우저를 앱 화면으로 등록하지 않습니다. 담당자 이름, 입력 문구와 개인 알림은 넣지 않습니다. CI 디버그 화면과 서명되지 않은 AAB는 검토 자료입니다.


## 업로드 직전 확인

- 위 상세 설명은 두 스토어 공통 초안입니다. 플랫폼별 브라우저 설명은 해당 스토어에만 넣습니다. [Play 정부 정보 지침](https://support.google.com/googleplay/android-developer/answer/9514050?hl=en)에 맞춰 민간 서비스 안내와 실제 출처 주소는 남깁니다. 공공데이터포털 네 자료 이외의 환승 예보 파일, 관세청 자료와 이미지·글꼴의 제공 조건도 확인합니다.
- [Play 미리보기 규격](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)과 [Apple 스크린샷 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)에 맞춰 제출 기기별로 검사합니다.
- Play는 등록된 업로드 인증서의 SHA-256 지문으로 서명한 AAB를 검사합니다. 앱 서명 인증서와 업로드 인증서가 다를 수 있습니다.
- iPhone은 Apple Distribution으로 서명한 아카이브를 검사합니다. 개발 서명으로 만든 로컬 검토본을 배포본으로 사용하지 않습니다. 최종 내보내기 결과는 Xcode 및 App Store Connect에서 별도 검증합니다.

```sh
python3 native/check_submission.py --aab app-release.aab --bundletool bundletool-all-1.18.3.jar --upload-sha256 "$UPLOAD_CERT_SHA256"
python3 native/check_submission.py --archive Koretail.xcarchive --distribution-sha256 "$APPLE_DISTRIBUTION_CERT_SHA256"
```
