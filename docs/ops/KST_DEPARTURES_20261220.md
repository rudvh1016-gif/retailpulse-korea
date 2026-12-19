# 출발편의 자정 전환과 검증

## 12/20 KST 운영 기록

- [00시 수집](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50502865083)에서 첫 페이지 연결이 두 차례 시간 초과로 끝났다. 수신한 페이지가 없었고 기존 일일 복구권은 소진됐다. 01시 08분경 공개 응답에는 12/19 확보한 12/20 공식 사전 일정 578편만 있었다. T2는 267편이었다. 당시 전주와 전월의 출발편 칸에는 당일 검증이 필요한 증감만 표시해 둘 다 비었다.
- [잠금 점검](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50509502934)과 [계정 한도](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50509683355)를 확인했다. [제한 복구](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50509879918)는 보호 조건에서 요청 없이 종료했다. [기존 공항 수집 작업](https://github.com/rudvh1016-gif/retailpulse-korea/actions/runs/50510130882)의 첫 실행기도 연결하지 못했지만 다음 실행기가 101페이지를 수집했다.
- 01시 22분 17초 수집분을 날짜 지정 및 기본 summary, flights, glance-week-reference에서 대조했다. T1 본관 173편, 탑승동 142편, T2 267편으로 총 582편이었다. 전주 12/13 T2는 261편이었다. 다음 날 12/21은 공식 예정표 571편으로 T1 본관 91편, 탑승동 218편, T2 262편이었다. 사전 배정은 달라질 수 있다. 당일 수집값도 마감 확정치는 아니다.
- 이 복구는 기존 운영 경로로 실행했다. 아래 변경의 실제 자동 실행 증거는 배포 이후 별도로 확인한다.

## 운영 확인 순서

1. 평소 전체 페이지 수집이 미래 날짜별 공식 일정을 확보한다. 21시부터 23시 30분 전까지 기존 실시간 작업에서 다음 날의 날짜, 물리 운항편 식별자와 중복, 수집 시각, 세 구역을 확인한다. 준비 완료 시 공급자 호출은 0회다.
2. 없거나 일부 구역이 빠졌다면 기존 승인과 실행 조건, 다른 수집 진행 여부, 잔여량을 재검사한다. 잠금을 얻은 뒤 한 날짜에 한 번만 복구한다. 같은 날짜의 공식 일정만 저장하고 다시 읽어 검증한다. 확인 불가능한 원본은 덮어쓰지 않는다. 자정용 125회는 남겨 둔다.
3. 날짜가 바뀌면 열린 화면과 절전 복귀 화면이 선택 날짜에 맞는 요약과 목록을 다시 읽는다. 사전 일정을 출발 예정으로 표시하고 화면에 전주와 전월 자료가 있으면 그 당시 수치를 따로 보여준다. 과거 자료와 사전 예정표를 빼서 증감을 만들지 않는다.
4. 당일 전체 페이지 수집 근거, 날짜, 수집 시각, 자료 상태와 대상 범위가 맞으면 자동 갱신 때 당일 출발편과 비교 수치를 함께 표시한다. 이전 날짜의 늦은 응답이나 부분 응답은 이 전환을 일으키지 않는다.
5. 첫 페이지에서 응답을 받기 전 정확한 연결 시간 초과이고 요청 1회 및 저장 0건이 장부와 일치할 때만 다음 실행기로 남은 기회를 넘긴다. 일일 승인 한 건, 총 125회 및 24시간 30분 공유 500회를 유지한다. 인증·할당량·형식 오류나 실행 여부가 불명확한 작업은 재시도하지 않는다.

## 재현

- node --experimental-sqlite --import tsx --test tests/airport-next-schedule.test.mjs tests/airport-midnight-production-contract.test.mjs tests/departure-handoff.test.ts tests/flights-client-cache.test.ts tests/summary-refresh-harness.test.mjs tests/presentation-clock.test.mjs
- npx playwright test e2e/glance-week-comparison.spec.ts --workers=2
- 화면 검증은 실제 운영 전환과 구분한다. 공개 응답 및 장애 당시 보존한 수치로 재구성한 전환과, 숫자 자체도 달라지는 합성 사례를 모두 사용한다. 기존 날짜 고정 화면과 오늘 화면에서 새로고침 없이 전환되는지 확인한다.
