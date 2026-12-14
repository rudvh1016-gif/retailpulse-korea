# 출시 담당자 확인표

1. App Store Connect와 Play Console에서 계정 명의·권한·기존 앱 등록과 영구 식별자를 확인합니다. 후보 식별자 com.koretaildata.worker.candidate는 기기 시험에 사용합니다.
2. 운영자 이경호 및 공개 문의처 gaeo1016@gmail.com을 확인했습니다. 실제 호스팅 로그 처리 범위·보관기간을 대조합니다. iPhone용 public/worker-iphone/privacy.html은 검토본입니다. 실제 방침의 공개 URL을 앱과 스토어에 넣고 비로그인 상태에서 확인합니다.
3. iOS 배포 팀·인증서·프로비저닝, Android 업로드 키와 앱 서명을 연결합니다. 기존 기록보다 높은 빌드 번호를 사용하고 TestFlight·Play 내부 테스트에서 최종 서명 빌드를 확인합니다.
4. 양쪽 실물 기기에서 터미널·날짜·근무 변경과 설정 유지, 데이터 없음, 오프라인 복귀, 외부 링크, 큰 글씨·화면 읽기를 점검합니다.
5. 실제 binary와 서버 운영 내역으로 개인정보 레이블 및 Data Safety, 광고·연령·콘텐츠 등급·앱 접근·가격·국가·제공 데이터 이용권을 확정합니다. API 조회에 날짜가 포함되고 근무지·근무시간은 앱 기기에 저장됩니다. 앱은 네이티브 코드에서 요약·날짜별 항공편·면세환율·국가통계 조회를 수행합니다. Android는 INTERNET 권한을 사용합니다. 호스팅의 IP·로그 보관 및 외부 웹 분석 설정은 운영 기준 확인 전 미수집으로 신고할 수 없습니다.
6. 적용 대상 Google 개인 계정이면 최소 12명이 연속 14일 참여한 뒤 프로덕션 권한을 신청합니다. 참여 시작 시각·인원은 콘솔에서 확인합니다. 각 스토어의 심사 접수, 승인, 실제 공개 상태를 각각 기록합니다.

한국어 등록 ZIP이 생성되면 이번 iPhone 후보와 동일한 버전인지 확인하세요. iOS 화면은 기기에서 저장한 JPEG이며, Google Play에는 서로 다른 기본 앱 화면 두 장을 사용합니다. 업로드 직전 스토어가 요구하는 기기 크기 및 실제 표시 데이터를 확인하세요.

[App Store Connect](https://appstoreconnect.apple.com/apps) · [Play Console](https://play.google.com/console/) · [Apple 화면 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) · [Google Play 홍보물](https://support.google.com/googleplay/android-developer/answer/9866151?hl=ko) · [Play 비공개 테스트](https://support.google.com/googleplay/android-developer/answer/14151465?hl=ko)

## iPhone 결제 전 점검과 제출 자료

기존 App Store Connect 앱 등록 여부는 **미확인**입니다. `com.koretaildata.worker.candidate`는 시뮬레이터·시험 빌드 전용입니다. 기존 앱 발견 시 기존 Bundle ID와 마지막 업로드 빌드 번호를 우선 확인하고, 해당 앱의 버전 정책에 맞는 더 높은 빌드 번호를 사용합니다. 현재 후보 번호 1은 시험용입니다.

PR의 **Employee app device check → iphone** 검사에서 동일 커밋의 iPhone unsigned Release와 `KORETAIL-iPhone-AppStore-Preflight` 자료를 받습니다. 웹 회귀 검사는 **iPhone prepayment verification → web**에 따로 있습니다. build.txt는 정확한 커밋·Xcode·SDK·MinimumOSVersion, screens.csv는 시뮬레이터 기기·런타임·각 JPEG 픽셀입니다. screens의 네 장은 설치된 Release 앱만 캡처합니다. 전체 검사가 실패한 실행은 결과 파일별로 확인합니다. 빈 화면·실패 상태·다른 SHA의 이미지는 제출 보류입니다. qa의 큰 글씨·다크모드 이미지는 품질 점검용입니다.

지원·방침 시안은 같은 자료의 preview 폴더에서 열 수 있습니다. 실제 주소에 반영하기 전 운영 로그·권리 범위와 개인정보 답안을 확정합니다. 무료·한국 우선·승인 후 수동 공개는 검토용이며 실제 설정은 미입력입니다. 공개·유료 결제·약관·배포 서명·업로드는 이 검사 범위 밖입니다.

iPhone 캡처는 기기에 설치한 Release 앱의 WebKit 화면에서 기존 버튼·설정 폼을 실행하고, 선택 탭과 보이는 섹션이 일치할 때 CoreSimulator가 화면 전체를 저장합니다. 검사 드라이버는 CI의 시뮬레이터용 Release에만 컴파일합니다. 기기용 archive와 시뮬레이터 앱의 전체 Web 화면 파일 해시를 대조합니다. 기기용 archive에는 포함하지 않습니다. 외부 브라우저 복귀는 앱이 실제 비활성화됐다가 복귀하는지 확인하며, 오프라인 시험은 기기 라디오 조작 대신 원래 데이터로 정상 조회한 뒤 네이티브 조회 경로에 오류를 주입하고 복원합니다. 접근성 이름 검사와 실제 VoiceOver 음성 탐색 결과를 구분합니다.

## iPhone 신청 전 실행할 검사

프로젝트 루트에서 후보 소스와 앱을 각각 검사합니다. `--app`은 CI의 서명 없는 iPhone 기기용 archive 안에 있는 Koretail.app을 가리킵니다. 시뮬레이터와 정식 서명 빌드에는 시험용 식별자 검사를 그대로 적용하지 않습니다.

```sh
python3 -B native/worker/ios/qa/test_store_readiness.py
python3 -B native/worker/ios/qa/store_readiness.py
python3 -B native/worker/ios/qa/store_readiness.py --app "$RUNNER_TEMP/Koretail.xcarchive/Products/Applications/Koretail.app"
```

- 소스 검사에서 한국어 이름·부제·설명·키워드 크기, 링크, 아이콘, 매니페스트를 대조합니다. Swift 컴파일러가 있는 경우 브리지 정책의 날짜·출처·외부 링크·공유 길이 경계 테스트도 실행합니다. Swift가 없는 환경에서는 해당 테스트 건너뜀을 표시합니다.
- 실제 기기용 산출물에서는 기기 종류와 SDK, 앱 이름·아이콘, 권한, 통신 예외, 매니페스트, 앱 내 문서, 다시 생성한 웹 리소스와의 일치 여부를 확인합니다. 서명·심사 통과는 이 검사로 판정할 수 없습니다.
- 제출 전 실기기에서는 한국어·영어·일본어·중국어 화면, 화면 확대와 가장 큰 글자에서 잘림, 다크 모드, VoiceOver 읽기 순서·버튼 이름·대화상자 포커스 복귀, 동작 줄이기, 외장 키보드 이동을 확인합니다. 실제로 검증한 기능만 접근성 설명에 표시합니다.
- 동일 날짜의 예보를 받은 뒤 비행기 모드에서 앱을 종료·재실행해 저장 시각과 읽기 가능 여부를 확인합니다. 관측·환율을 새 자료처럼 표시하지 않는지 보고 연결을 복구합니다. 근무 설정 초기화를 한 번 취소하고 다시 확인한 후 저장 조건·준비 목록·캐시의 삭제를 검증합니다.
- 공유 시트에 터미널·조회일·예보 시각과 수치만 있는지 확인합니다. 시작·종료 시각, 세부 위치, 업종, 준비 목록은 포함하지 않습니다. 공유를 취소하고 앱이 멈추지 않는지 봅니다. 지원 메일 앱이 없을 때의 안내와 외부 링크 복귀도 점검합니다.

## 승인과 계정 권한이 필요한 작업

1. 메일·서버 보관 정책, 서비스 제공기관 안내 문구 협의, 자료·글꼴·캐릭터 재배포 권리를 [검토표](worker-iphone-disclosures.md)로 대조합니다. 방침 시행일과 운영자 연락처를 확정하고 승인된 문서만 웹과 앱에 함께 반영합니다. 로그인 없이 HTTPS 지원·방침 주소를 각각 열어 최종 응답 200, 본문과 상호 링크를 확인합니다.
2. Apple Developer Program 가입 상태와 기존 레코드, 판매자 명의, 팀 권한, 약관, 영구 Bundle ID와 SKU, 버전과 빌드 번호를 확인합니다. 시험용 ID와 빌드 1을 운영에 자동 사용하지 않습니다. 인증서·프로파일이나 심사 전용 연락처는 이 저장소에 넣지 않습니다.
3. 배포용 archive의 Xcode Organizer 개인정보 보고서와 실제 서버 처리를 대조해 개인정보 라벨, 연령 등급, 콘텐츠 권리, 수출 규정과 지역별 거래자 요건을 작성합니다. 서명된 빌드를 Validate App으로 확인하고 권한을 받은 후 TestFlight에서 실기기로 검증합니다.
4. [등록 문안](iphone-ko.json)과 같은 버전의 실제 스크린샷을 사용합니다. 기기 크기·픽셀·현재 Apple 요구 사항과 대조하고 첫 실행, 준비 목록, 예보 출처를 가리지 않는 컷만 선정합니다. 가격·지역·출시 방식과 심사 연락처를 확인한 뒤 담당자가 검토 제출을 승인합니다. Apple의 승인과 실제 공개는 별도 결과로 기록합니다.

## 실제 계정으로 서명할 때

기존 앱의 영구 식별자와 Apple 팀을 먼저 확인합니다. Xcode 설정에서 해당 계정과 프로비저닝을 연결하고 App Store Connect의 기존 빌드보다 높은 번호를 지정합니다. 아래 명령은 Mac에 새로운 로컬 아카이브만 생성합니다. 등록 정보와 계정을 변경하거나 업로드하지 않습니다.

```sh
python3 -B native/worker/ios/qa/archive_release.py \
  --team "$APPLE_TEAM_ID" --identifier "$APP_BUNDLE_ID" \
  --version "$APP_VERSION" --build "$APP_BUILD" \
  --archive "$HOME/Desktop/Koretail-$APP_BUILD.xcarchive"
```

도구가 실제 앱의 번들 ID, 버전, 팀, 코드 서명, 아이콘, 개인정보 매니페스트, 오프라인 번들을 확인합니다. 시험용 식별자와 기존 아카이브 경로는 거부합니다. 성공한 뒤 Xcode Organizer에서 Validate App으로 Apple 검증을 진행합니다. 위의 운영자 확인 항목과 실물 기기 검증이 끝난 뒤에만 배포 대상을 선택합니다.
