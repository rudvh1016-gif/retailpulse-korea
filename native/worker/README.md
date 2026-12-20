# 코리테일 근무 앱 후보

인천공항 예보와 날짜별 항공편, 면세환율, 월별 여객 자료를 코리테일 공개 API에서 조회합니다. iPhone은 전용 근무 화면과 도움말·개인정보 안내, 글꼴 고지를 앱에 포함합니다. 근무 설정·준비 항목·예보는 기기에 저장하며, 브리핑 공유는 iOS 공유 시트를 사용합니다. Android는 운영 모바일웹 koretaildata.com/ko를 호환 브라우저에서 엽니다. [Android 후보와 검사·제출 자료](../../docs/android-play/README.md)를 확인하세요. 데모 기준일 자료와 직원 테스트 화면은 앱 번들에서 제외합니다.

iPhone 심사용 [등록 문안](../../docs/app-store/worker-listing-ko.md), [개인정보 검토표](../../docs/app-store/worker-iphone-disclosures.md), [서명 전 검사와 제출 순서](../../docs/app-store/worker-release-ko.md)를 함께 확인하세요.

## 빌드

- iOS는 Xcode에서 `native/worker/ios/Koretail.xcodeproj`의 Koretail scheme을 엽니다. 실기기용 서명 전 검사는 `xcodebuild -project native/worker/ios/Koretail.xcodeproj -scheme Koretail -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build`로 실행합니다. 심사용 아카이브는 개발자 팀, 등록된 Bundle ID, 현재 스토어 빌드 번호를 확인하고 서명해야 합니다.
- Android는 JDK 17, Gradle 8.11.1, Android SDK 36으로 `gradle -p native/worker/android :app:lintRelease :app:bundleRelease`를 실행합니다. 개발 중인 두 프로젝트는 후보용 식별자 `com.koretaildata.worker.candidate`를 사용합니다. 등록된 패키지명이 있다면 빌드 시 `-PkoretailApplicationId=등록된패키지명`을 지정합니다. 업로드 키와 스토어 자격 증명은 저장소에 넣지 않습니다.
- GitHub Actions의 **Employee app candidate**가 실행되면 Android 서명 전 AAB와 검사 파일을 보관합니다. 실제 Android 화면은 **Employee app device check**의 koretail-android-emulator에서 확인합니다. 두 산출물은 스토어 제출 영수증과 구분합니다.

## iPhone 스토어 등록 문안 초안

**이름**  코리테일  
**한 줄 소개**  인천공항 면세점 근무자를 위한 출국객 예보와 출국장 대기  
**설명**  내 터미널과 근무시간을 선택하면 언제 예상 출국객이 가장 많은지 시간대별로 확인할 수 있습니다. 터미널별 예보와 출국장 관측에는 자료 기준을 함께 표시합니다. 국가·노선, 국가별 일정, 면세환율과 매장 준비 자료도 이용할 수 있습니다. 인천공항에서 근무하는 분을 위한 독립 서비스입니다.  
**심사 경로**  로그인 없이 T2 → 근무시간 변경 → 오전 7시~오후 3시 → 시간대별 표를 확인합니다. 수집 시점에 따라 예보와 대기가 달라집니다. 인터넷 연결이 끊기면 이전에 받은 같은 날짜의 완전한 예보가 있을 때 저장 시각과 함께 보여줍니다.  
**접수 전**  콘솔에서 기존 앱 레코드·개발자 명의와 영구 식별자, 테스트 자격, 서명 권한, 공개 지원/개인정보처리방침 주소 및 실제 수집 항목을 확인합니다. 양쪽 실기기로 내비게이션·연결 실패·복귀를 검증한 후 최종 빌드 화면으로 스크린샷을 만듭니다.
