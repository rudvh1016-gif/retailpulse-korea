# 코리테일 Android 비공개 테스트 인계

- [내가 누를 메뉴 순서](인계순서.md)
- [한국어 스토어 문안과 변경 사항](등록정보.md) · [이미지 파일](media/)
- [개인정보·데이터 보안·심사·사용권](심사와권리.md)
- [갤럭시 두 대 점검표와 테스터 안내·빈 기록 양식](갤럭시와테스터.md)

## 앱 후보와 서명 전 검사

검토 PR의 기반은 #671입니다. 12월 17일 작업 시작 시 main b5682111, #663 6d2afb74, #671 855758ec를 확인했습니다. #663 및 #671의 Android 빌드와 기기 검사는 통과했습니다. #671의 이후 변경 822d5153에서 Android에 적용되는 소개 링크 문구를 반영했습니다. 별도 브랜치에서 Android만 바뀌도록 구성했습니다.

[재빌드한 미서명 AAB](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49832099595/artifacts/17014678532) · [검사 파일 다운로드](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49832099595/artifacts/17015358120) · [release 빌드·lint·bundletool 로그](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49832099595/job/153542554514)

| 검사 | 배포 전 후보의 실제 결과 |
|---|---|
| 구현 커밋 | ab50d85874faf513f7b2fd77701aecbba25155a8 |
| 크기·SHA-256 | 2,927,451바이트 · a0807ad8e9116ae79112e5dca45baffbb1dad7c04446c7fac1d282cfb27a8010 |
| API·버전 | compile/target 36, min 26. com.koretaildata.worker.candidate, versionCode 1, versionName 1.0. 계정의 운영 이력 미확인 |
| 권한 | INTERNET(공개 자료 조회), ACCESS_NETWORK_STATE(WebView의 연결 상태 감지). 둘 다 설치 시 일반 권한 |
| 서명·무결성 | Google bundletool 1.18.3 validate, dump manifest 및 로컬 ZIP CRC/해시 대조 통과. 서명 파일 없음. 이 AAB는 Play에 바로 업로드할 수 없음 |
| 네이티브·의존성 | 모든 모듈 경로에서 .so 0개. ELF 및 APK 내 네이티브 라이브러리 16KB 정렬 검사 대상 없음. releaseRuntimeClasspath에 추가 의존성 없음. 시스템 WebView/Android SDK 사용 |
| lintRelease | 오류 0, 경고 5. API 33 뒤로 가기 속성, 빌드 플러그인 업데이트 안내, WebView JavaScript, 백업 정책 속성, 런처 아이콘 외곽 형태 |
| 로컬 추가 재현 | 패키징한 HTML/JS의 Chromium 390×844 검사에서 T2 예보 읽기 실패 중 예정편 유지, 오래된 대기의 확인 시각, 일부 잘못된 편명 제외, 저장본·다른 날짜 캐시 차단·연결 복귀 통과. 인위적 입력은 스토어 캡처에 미사용 |
| 실물 | 갤럭시 2대 모두 실물 미검증. 사용자 피드백과 14일 연속 참여 결과 미생성 |

운영용 패키지·버전·서명을 변경한 뒤에는 새 파일로 검사해야 합니다. Google Play의 휴대전화 신규 앱 기준은 [대상 API 36 이상](https://support.google.com/googleplay/android-developer/answer/11926878)입니다.
