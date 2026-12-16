# 코리테일 Android 비공개 테스트 인계

- [내가 누를 메뉴 순서](인계순서.md)
- [한국어 스토어 문안과 변경 사항](등록정보.md) · [이미지 파일](media/)
- [개인정보·데이터 보안·심사·사용권](심사와권리.md)
- [갤럭시 두 대 점검표와 테스터 안내·빈 기록 양식](갤럭시와테스터.md)

## 앱 후보와 서명 전 검사

검토 PR의 기반은 #671입니다. 12월 17일 작업 시작 시 main b5682111, #663 6d2afb74, #671 855758ec를 확인했습니다. #663 및 #671의 Android 빌드와 기기 검사는 통과했습니다. #671의 이후 변경 822d5153에서 Android에 적용되는 소개 링크 문구를 반영했습니다. 별도 브랜치에서 Android만 바뀌도록 구성했습니다.

[재빌드한 미서명 AAB](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716514/artifacts/17019571149) · [검사 파일 다운로드](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716514/artifacts/17017594211) · [release 빌드·lint·bundletool 로그](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716514/job/153562575518)

| 검사 | 배포 전 후보의 실제 결과 |
|---|---|
| 구현 커밋 | 98ae2ec3ce44852bfe6446d7e676b808da7b7c27 |
| 크기·SHA-256 | 2,927,580바이트 · 451410ca3f1bb4b2547bc817bdece02eeb349f240a9edfe290b502d6ea8b8caf |
| API·버전 | compile/target 36, min 26. com.koretaildata.worker.candidate, versionCode 1, versionName 1.0. 계정의 운영 이력 미확인 |
| 권한 | INTERNET(공개 자료 조회), ACCESS_NETWORK_STATE(WebView의 연결 상태 감지). 둘 다 설치 시 일반 권한 |
| 서명·무결성 | Google bundletool 1.18.3 validate, dump manifest 및 로컬 ZIP CRC/해시 대조 통과. 서명 파일 없음. 이 AAB는 Play에 바로 업로드할 수 없음 |
| 네이티브·의존성 | 모든 모듈 경로에서 .so 0개. ELF 및 APK 내 네이티브 라이브러리 16KB 정렬 검사 대상 없음. releaseRuntimeClasspath에 추가 의존성 없음. 시스템 WebView/Android SDK 사용 |
| lintRelease | 오류 0, 경고 5. API 33 뒤로 가기 속성, 빌드 플러그인 업데이트 안내, WebView JavaScript, 백업 정책 속성, 런처 아이콘 외곽 형태 |
| 로컬 추가 재현 | 패키징한 HTML/JS의 Chromium 390×844 검사에서 T2 예보 읽기 실패 중 예정편 유지, 오래된 대기의 확인 시각, 일부 잘못된 편명 제외, 저장본·다른 날짜 캐시 차단·연결 복귀 통과. 인위적 입력은 스토어 캡처에 미사용 |
| Android 16 가상 기기 | 첫 실행, T1·T2 선택, 출발 항공편·대기 시각, 앱 내 브리핑, 시스템 뒤로, 대화창 닫기, 화면 잠금·해제, 비행기 모드 전환 후 실패·저장본·재조회 통과. 재현용 지연 및 일부 소스 실패·다른 날짜에 캐시 없음·복구 검사도 통과 |
| 실물 | 갤럭시 2대 모두 실물 미검증. 사용자 피드백과 14일 연속 참여 결과 미생성 |

운영용 패키지·버전·서명을 변경한 뒤에는 새 파일로 검사해야 합니다. Google Play의 휴대전화 신규 앱 기준은 [대상 API 36 이상](https://support.google.com/googleplay/android-developer/answer/11926878)입니다.

[갤럭시 사전 점검용 디버그 APK](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716603/artifacts/17019172239)는 Play 업로드 전에 설치할 수 있습니다. 최종 릴리스 AAB와 디버그 APK에 들어 있는 전체 화면 에셋의 바이트를 대조했습니다.

## 실제 기기 화면과 검사 경계

[API 36 에뮬레이터 로그](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716603/job/153562576295) · [원본 PNG 6장 다운로드](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49837716603/artifacts/17018402178)

같은 소스의 디버그 APK를 설치해 확인했습니다. KST 12월 17일 테스트에서 T1은 확인된 출발편 147편, T2는 246편, T2의 예상 출국객이 가장 많은 시간은 06:00~07:00이었습니다. 조회 시점의 수치입니다. 비행기 모드는 Android 설정을 실제 전환했습니다. 1.8초 지연과 일부 소스 오류는 설치 앱의 테스트 세션에만 주입했습니다. 갤럭시·Play 배포본 검증과 14일 테스터 실적은 별도입니다.

Play 휴대전화 이미지 4장의 권장 등록 순서는 [T1 한눈에](media/phone-1-t1.png), [T2 근무 브리핑](media/phone-2-briefing.png), [출발 항공편](media/phone-3-flights.png), [첫 소개](media/phone-4-intro.png)입니다. 1080×1920 PNG로, 원본의 불투명 알파 채널만 제거하고 RGB 픽셀 동일성을 대조했습니다. [아이콘](media/play-icon-512.png)과 [그래픽](media/play-feature-1024x500.png)을 각 전용 입력란에 넣습니다.
