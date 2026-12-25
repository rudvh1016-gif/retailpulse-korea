# 모바일 웹과 같은 코리테일 iPhone 검토본

이 프로젝트는 한국어 모바일 웹을 기준으로 검토하는 별도의 iPhone 대상이다. 기존 4개 메뉴의 앱 전용 첫 화면이나 Android 프로젝트를 포함하지 않는다. 웹과 같은 순서로 한눈에, 공항현황, 국가별 흐름, 미리 준비, 더보기를 사용한다.

## 맥에서 확인하기

저장소 루트에서 잠금 파일로 의존성을 준비하고 다음 명령을 실행한다. Xcode 빌드 전에 매번 최신 공용 화면과 아이콘을 묶는다. 생성한 파일은 커밋하지 않는다.

```sh
node native/iphone/build.mjs
node --import tsx native/iphone/qa/check.mjs
xcrun swiftc native/iphone/BridgePolicy.swift native/iphone/qa/main.swift -o "$TMPDIR/koretail-policy"
"$TMPDIR/koretail-policy"
xcodebuild -project native/iphone/Koretail.xcodeproj -scheme Koretail -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build
```

- 시뮬레이터 Debug에서만 실행 인자 `-CheckMobileLayout`으로 공지를 닫고 `-CheckOfflineCopy`로 정상 로드 후 저장 화면을 확인할 수 있다. 실제 기기와 Release에는 이 동작이 없다.
- 온라인에서는 공식 홈페이지가 화면과 앱 내 이동을 담당한다. 손가락으로 뒤로 가기, 파일 내보내기 및 시스템 공유창을 사용한다. 외부 HTTPS 링크는 직접 선택할 때 기본 브라우저로 연다. 네이티브 메시지 핸들러를 원격 문서에 제공하지 않는다.
- 네트워크에 연결할 수 없는 첫 실행을 위해 같은 React 화면과 스타일, 폰트, 아이콘을 포함한다. 앱에서 이미 받은 당일 공개 요약 한 건만 재사용한다. 오프라인에서는 저장 시각을 표시하며 과거 대기 관측값은 제외한다. 저장본이 없으면 빈 상태를 알린다. 실시간 연결이 필요한 작업은 연결 복귀 후 확인한다.
- 앱의 웹 저장소는 Safari와 다르다. 이전 개인 체험본은 로컬 파일에 저장했던 근무지·근무시간과 인계·보고 텍스트를 해당 앱 내부에서만 한 번 변환한다. 이미 저장된 새 양식을 덮어쓰지 않는다. 웹 양식은 T1과 T2 단위여서 이전 전체와 탑승동 전용 날짜별 문구는 다른 구역으로 옮기지 않는다. 기존 파일의 원문은 삭제하지 않는다. 서로 다른 항목의 선택 상태와 이전 앱의 체크 목록은 동일하게 매핑되지 않는다.
- 앱은 기본 통계 동의를 끄고 외부 도메인의 리소스와 지정한 통계 요청을 차단한다. 더보기에서 앱 전용 방침 /privacy/iphone과 공용 문의처 /support를 연다. 최초 온라인 요청 전 국외 이전을 선택하며 온라인 연결 설정에서 철회한다. 운영 정책과 문의처의 확정, 계정 설정, 저장 항목과 삭제 방법, 제3자 자료 사용 조건, 측정 설정 고지 및 App Store 개인정보 답변을 출시 전에 검토한다. iPhone과 웹은 같은 면세환율·달러 계산기, 환승 예고와 합산 비교를 제공한다. 환승 예고는 도착 기준 환승 보안검색 예상 인원이며 출국장 예보와의 단순 합계는 실제 출국객 수가 아니다. 출국장 예보와 실제 대기 관측, 출발편을 구분한다.
- Debug 식별자는 개인 검토용이다. Release 1.0 (4)의 com.koretaildata.koretail은 등록 전 제안값이다. 영구 식별자와 개발자 팀을 확인하고 서명, 업로드, 제출, 출시는 별도 승인 절차로 진행한다. 실제 앱 화면과 메타데이터는 이번 버전으로 새로 준비한다. App Review 4.2의 실질적인 유용성은 Apple이 판단한다.


## 심사 전 점검

루트에서 `npm ci --ignore-scripts`와 위 번들 생성을 마친 다음 실행한다. [iPhone preflight](../../.github/workflows/iphone-preflight.yml)도 같은 명령으로 검사한다.

```sh
node --import tsx native/iphone/qa/check.mjs --webkit
bash native/iphone/qa/archive.sh
bash native/iphone/qa/simulator.sh
```

- 첫 검사는 로컬 예시로 기기 저장과 자정 전환을 검증한다. Playwright에 Chromium과 WebKit이 설치되어 있어야 한다.
- Mac에서는 iOS 26 이상 SDK로 만든 미서명 기기용 아카이브의 아이콘, 버전, 카메라 설명, 개인정보 매니페스트 및 시뮬레이터 검사 코드 제외 여부를 확인한다. 이 아카이브는 업로드할 수 없다.
- 시뮬레이터에서 첫 연결을 거절한 뒤 오프라인 첫 화면을 확인한다. 다시 연결에서 온라인을 선택하고 운영 사이트의 탭을 눌러 저장한다. 연결 중단 시 당일 저장본으로 진입해 더보기에서 동의를 철회하고, 저장 시각이 그대로 남는지 확인한다. 온라인 다섯 장과 연결 장애 재현 화면 한 장은 `outputs/iphone`에 남는다. 운영 웹이 최신 앱용 분기를 제공하는지, 오류·빈 자료·안내창·권리 미확인 수치가 없는지 검토한 화면만 사용한다. 계정, 개인 자료와 서명 파일을 저장소 또는 공개 아티팩트에 넣지 않는다.
- [현재 설명과 심사 메모](../../docs/app-store/iphone-ko.json)는 한국어 근무 흐름 기준이다. 지원·개인정보 주소와 앱 내부 링크, 실제 처리 내역과 제출 답변을 대조한다. 일반 안내만 있는 상태라면 제출을 보류한다.
- 배포 서명 후 실기기에서 최초 실행·재시작, 인계 양식 저장·삭제, PNG 공유창 열기·취소, 사진 촬영 거부 후 복귀, 오프라인 복구를 확인한다. 계정에 등록된 식별자·팀·빌드 번호와 App Store Connect 앱이 일치해야 한다.
