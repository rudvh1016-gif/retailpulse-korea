# 출시 담당자 확인표

1. App Store Connect와 Play Console에서 계정 명의·권한·기존 앱 등록과 영구 식별자를 확인합니다. 후보 식별자 com.koretaildata.worker.candidate는 기기 시험에 사용합니다.
2. 운영자 이경호 및 공개 문의처 gaeo1016@gmail.com을 확인했습니다. 실제 호스팅 로그 처리 범위·보관기간을 대조합니다. 기존 privacy-draft.md는 운영자 검토용입니다. 실제 방침의 공개 URL을 앱과 스토어에 넣고 비로그인 상태에서 확인합니다.
3. iOS 배포 팀·인증서·프로비저닝, Android 업로드 키와 앱 서명을 연결합니다. 기존 기록보다 높은 빌드 번호를 사용하고 TestFlight·Play 내부 테스트에서 최종 서명 빌드를 확인합니다.
4. 양쪽 실물 기기에서 터미널·날짜·근무 변경과 설정 유지, 데이터 없음, 오프라인 복귀, 외부 링크, 큰 글씨·화면 읽기를 점검합니다.
5. 실제 binary와 서버 운영 내역으로 개인정보 레이블 및 Data Safety, 광고·연령·콘텐츠 등급·앱 접근·가격·국가·제공 데이터 이용권을 확정합니다. API 조회에 날짜가 포함되고 근무지·근무시간은 앱 기기에 저장됩니다. 앱은 네이티브 코드에서 요약·면세환율·국가통계 조회를 수행합니다. Android는 INTERNET 권한을 사용합니다. 호스팅의 IP·로그 보관 및 외부 웹 분석 설정은 운영 기준 확인 전 미수집으로 신고할 수 없습니다.
6. 적용 대상 Google 개인 계정이면 최소 12명이 연속 14일 참여한 뒤 프로덕션 권한을 신청합니다. 참여 시작 시각·인원은 콘솔에서 확인합니다. 각 스토어의 심사 접수, 승인, 실제 공개 상태를 각각 기록합니다.

그래픽 원본과 단말 화면은 한국어 등록 ZIP에 들어갑니다. iOS 화면은 기기에서 저장한 JPEG이며, Google Play에는 서로 다른 기본 앱 화면 두 장을 사용합니다. 업로드 직전 스토어가 요구하는 기기 크기 및 실제 표시 데이터를 확인하세요.

[App Store Connect](https://appstoreconnect.apple.com/apps) · [Play Console](https://play.google.com/console/) · [Apple 화면 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/) · [Google Play 홍보물](https://support.google.com/googleplay/android-developer/answer/9866151?hl=ko) · [Play 비공개 테스트](https://support.google.com/googleplay/android-developer/answer/14151465?hl=ko)

## iPhone 결제 전 점검과 제출 자료

기존 App Store Connect 앱 등록 여부는 **미확인**입니다. `com.koretaildata.worker.candidate`는 시뮬레이터·시험 빌드 전용입니다. 기존 앱 발견 시 기존 Bundle ID와 마지막 업로드 빌드 번호를 우선 확인하고, 해당 앱의 버전 정책에 맞는 더 높은 빌드 번호를 사용합니다. 현재 후보 번호 1은 시험용입니다.

PR의 **Employee app device check → iphone** 검사에서 동일 커밋의 iPhone unsigned Release와 `KORETAIL-iPhone-AppStore-Preflight` 자료를 받습니다. 웹 회귀 검사는 **iPhone prepayment verification → web**에 따로 있습니다. build.txt는 정확한 커밋·Xcode·SDK·MinimumOSVersion, screens.csv는 시뮬레이터 기기·런타임·각 JPEG 픽셀입니다. screens의 네 장은 설치된 Release 앱만 캡처합니다. 전체 검사가 실패한 실행은 결과 파일별로 확인합니다. 빈 화면·실패 상태·다른 SHA의 이미지는 제출 보류입니다. qa의 큰 글씨·다크모드 이미지는 품질 점검용입니다.

지원·방침 시안은 같은 자료의 preview 폴더에서 열 수 있습니다. 실제 주소에 반영하기 전 운영 로그·권리 범위와 개인정보 답안을 확정합니다. 무료·한국 우선·승인 후 수동 공개는 검토용이며 실제 설정은 미입력입니다. 공개·유료 결제·약관·배포 서명·업로드는 이 검사 범위 밖입니다.

iPhone 캡처는 기기에 설치한 Release 앱의 WebKit 화면에서 기존 버튼·설정 폼을 실행하고, 선택 탭과 보이는 섹션이 일치할 때 CoreSimulator가 화면 전체를 저장합니다. 검사 드라이버는 CI의 시뮬레이터용 Release에만 컴파일합니다. 기기용 archive와 시뮬레이터 앱의 전체 Web 화면 파일 해시를 대조합니다. 기기용 archive에는 포함하지 않습니다. 외부 브라우저 복귀는 앱이 실제 비활성화됐다가 복귀하는지 확인하며, 오프라인 시험은 기기 라디오 조작 대신 원래 데이터로 정상 조회한 뒤 네이티브 조회 경로에 오류를 주입하고 복원합니다. 접근성 이름 검사와 실제 VoiceOver 음성 탐색 결과를 구분합니다.
