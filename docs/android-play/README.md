# 코리테일 Android 비공개 테스트 후보

Android는 같은 운영 주소 https://koretaildata.com/ko 를 엽니다. 모바일웹에서 배포한 HTML·CSS·JS와 현재 데이터를 그대로 사용합니다. 메뉴나 근무 브리핑을 별도로 복제하지 않습니다. 운영 웹 변경은 브라우저 캐시 갱신에 따라 Android에도 반영됩니다.

[운영자가 누를 순서](인계순서.md) · [스토어 문안](등록정보.md) · [이미지](media/) · [정책·권리·심사 답안](심사와권리.md) · [갤럭시·테스터 양식](갤럭시와테스터.md)

## 다시 빌드한 AAB

- 확인 시점 origin/main f7704f38, #663 6d2afb74, #671 822d5153. 두 기존 PR의 Android 빌드와 가상 기기 검사는 성공했습니다. 새 후보는 #671의 Android 빌드 설정을 이어 사용합니다.
- 검사 파일에 들어 있는 값은 임시 패키지 com.koretaildata.worker.candidate, 버전 1.0(코드 1), 최소 API 26, 대상 API 36입니다. 운영용 이름·서명·버전 이력은 미확인입니다.
- AndroidX Browser 1.9.0과 그 전이 의존성을 사용합니다. Kotlin BOM 1.8.22로 표준 라이브러리 버전을 맞췄습니다. 릴리스 매니페스트의 uses-permission은 앱 자체 서명 수준의 DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION 하나입니다. 위치·사진·알림 런타임 권한은 요청하지 않습니다. 통신·파일 선택은 브라우저가 처리합니다.
- release lint 오류 0, 경고 4. 빌드 도구/버전, 백업 설정, 아이콘 모양에 관한 경고입니다. bundletool 1.18.3 validate와 압축 무결성 검사를 통과했습니다. 네이티브 .so는 0개로 16KB ELF/압축 정렬 검사 대상이 없습니다. Android 번들에 이전 HTML/JS와 스토어 서명이 없습니다.
- 다운로드용 AAB 크기 1,985,960바이트, SHA-256 `c60a07bb34c39ed38e3532a67639fe36697865f4a2d7dfb887c390d6792b6afd`. **미서명 검사본이므로 Play에 바로 업로드할 수 없습니다.**

[미서명 AAB](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49841885369/artifacts/17020489170) · [매니페스트·의존성·lint·해시](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49841885369/artifacts/17020703817) · [빌드 실행](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/49841885369/job/153577439897) · [Google 대상 버전](https://support.google.com/googleplay/android-developer/answer/11926878)

## 운영 모바일웹에서 별도로 재현한 조건

Windows의 실제 Chrome에 Pixel 7 크기와 모바일 브라우저 설정을 적용했습니다. 테스트 브라우저에만 운항 응답을 2초 지연시키고 1편을 빼고 다른 1편의 편명을 비웠습니다. 12월 17일 조회에서 T2 07:00–15:00 브리핑은 131편을 표시했고, 출국객 예상 피크 07:00–08:00도 남았습니다. 항공편 자료 수집 시각도 표시했습니다. 수치는 당시 자료입니다.

운항 요청만 HTTP 503으로 바꾸면 ‘선택한 근무시간의 자료가 없습니다.’가 표시되고 승객 예보 영역이 남았습니다. 문구만으로 네트워크 실패와 자료 자체가 없는 경우를 구분하기 어렵습니다. 열린 페이지에서 연결을 끊으면 기존 본문이 남았고, 서비스 워커를 끈 새 페이지 요청은 브라우저 연결 오류를 냈습니다. 연결 복구 뒤 다시 열면 홈이 표시됐습니다. 전체 오프라인 이용을 보장하지 않습니다.

Android는 운영 사이트의 오류 안내도 그대로 사용합니다. 오류 문구 구분이 필요하면 별도 운영 웹 반영으로 개선해야 합니다. 운영 사이트의 도메인 연결 파일은 HTTP 404여서 브라우저 주소창이 표시됩니다. [앱과 도메인 연결 반영안](도메인연결.md)

실물 갤럭시 두 대, Play 서명 배포본, 14일 테스터 결과는 미검증입니다.
