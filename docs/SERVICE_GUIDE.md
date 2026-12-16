# 코리테일 서비스 소개

한국어 홈 첫 방문에 public/service-guide.html을 열며 기록은 기기와 브라우저별로 저장한다. 공유한 상세 경로와 날짜, 탭, 해시, 기존 공지 숨김 선택은 유지한다. ‘한눈에 열기’를 선택할 때만 다음 방문부터 홈을 바로 연다. 소개를 닫은 경우 다음 방문에도 소개를 연다. 더보기에서 다시 열거나 소개 주소만 공유할 수 있다. 코리는 공식 public/kori-welcome-20261216.webp와 작은 아이콘용 public/kori-mark-20261216.webp를 사용한다.

통로 사진 아래에서 근무지를 고르고 오전 또는 오후를 선택한다. 스크롤, 단계 버튼이나 다음 버튼으로 시간별 예보, 목적지별 확인된 출발편, 업종별 준비 사항을 살펴본다. 12월 16일 0시 21분 기준 확인된 편수만 표시한다. 이 조작은 사용자의 실제 근무 설정에 저장되지 않는다.

매장 준비에서 뷰티, 패션, 주류, 담배, 식음료를 선택하면 업종마다 자주 듣는 질문 두 가지와 준비할 일, 답변 예시가 나온다. 실제 한국어 브리핑에서 기존 주류·담배 설정을 쓰면 주류와 담배 항목을 각각 펼칠 수 있다. 가격, 혜택, 재고는 매장에서 직접 확인하며 도착지별 반입 수량을 임의로 제시하지 않는다.

## 예시 기준

2026년 12월 16일 인천공항 전체의 출발 예보와 전날 23시 42분 수집한 목적지별 출발편으로 고정한 설명용 예시다. 실시간 정보는 연결한 본 서비스에서 확인한다. 여객 국적이나 목적지 점유율과 구분한다.

[공항 월별 자료](https://koretaildata.com/api/live/airport-months?month=2026-12)에서 2026년 11월 30일분 ALL.destinationCountries를 사용한다. 신장률은 (해당일 편수 ÷ (전월 편수 ÷ 포함일 수) − 1) × 100이다. 전월 평균은 중간 반올림하지 않고 lib/change-rate.ts의 표기대로 표시한다.

|목적지|12월 16일|11월 합계|신장률|
|---|---:|---:|---:|
|일본|163|4862|+1%|
|중국|119|3629|△ 2%|
|베트남|50|1456|+3%|

## 사진 출처

[Unsplash License](https://unsplash.com/license)로 제공된 다섯 장의 사진을 사용한다.

- silver.webp · [Sam · 은색 여행 가방 두 개](https://unsplash.com/photos/a-couple-of-silver-suitcases-sitting-next-to-each-other-bNrqZllUE8Q)
- walkway.webp · [H&CO · 인천공항 이동 통로](https://unsplash.com/photos/people-on-elevator-inside-building-AYUNr59EYEg)
- lounge.webp · [Priscilla Du Preez · 인천공항 대합실](https://unsplash.com/photos/a-black-and-white-photo-of-a-train-station-mbcmlXggOWY)
- terminal.webp · [Hannah Park · 인천공항 H 표지](https://unsplash.com/photos/a-large-sign-in-a-building-u2g8dL6gBNE)
- passage.webp · [Andrea De Santis · 인천공항으로 이어지는 통로](https://unsplash.com/photos/a-long-hallway-in-a-building-with-a-person-walking-down-it-FfgUYU7jeCk)

## 글꼴과 조작

한글은 [Pretendard Variable](https://github.com/orioncactus/pretendard)을 사용한다. 웹용 Koretail Guide는 소개에 표시되는 문자만 추린 OFL 부분 글꼴이다. 저작권과 이용 조건은 public/guide/OFL.txt에 보관한다. 큰 제목 590, 카드 구간 제목 550, 본문 410이다. 앱은 이미 번들에 포함된 Pretendard Variable 원본을 사용한다.

첫 카드에서 터미널을 고르면 그 터미널의 예상 승객이 가장 많은 시간으로 이동한다. 시간 막대를 누르거나 좌우 화살표, 키보드 방향키로 시간대를 바꾼다. 0시에는 전날 자료를 추정하지 않는다. T1에는 탑승동을 포함한다.

## 모바일 스크롤

오른쪽 위 메뉴의 ‘스크롤 효과’에서 ‘기본’과 ‘강하게’를 고를 수 있다. 처음에는 ‘강하게’를 적용하고 바꾼 값은 해당 브라우저의 `koretail:service-guide:motion`에 저장한다. 저장이 차단돼도 현재 페이지에서는 바뀐다. 동작 줄이기를 켜면 기기 설정을 우선하고 효과 메뉴를 숨긴다. 다시 끄면 이전 선택으로 돌아간다.

‘강하게’에서는 대기 시간으로 넘어갈 때 휴대폰이 옆으로 기울고 목적지 표는 아래에서 올라온다. 코리가 곡선을 따라 제목 위에 자리 잡고 터미널 차트가 시간 순서대로 펼쳐진다. 공항 카드는 가운데에 올 때 정면을 향하며 통로 사진은 세로로 긴 창에서 전체 화면으로 넓어진다. 근무 브리핑에서는 출발편 표와 매장 준비가 서로 다른 방향으로 들어온다. 스크롤 거리와 예보 수치는 두 설정이 같다.

세로 화면에서 첫 예보 카드와 캐리어 사진은 다른 속도로 움직인다. 휴대폰 안에서 승객 예보, 대기 시간, 목적지가 넘어가고 코리가 다음 두 줄의 문장으로 이어진다. 터미널별 막대는 차트가 보일 때 순서대로 올라온다. 공항 정보 카드 다섯 장은 세로 스크롤을 따라 좌우로 지나간다. 손으로 옆으로 밀거나 화살표로 고른 위치에서 세로 스크롤을 이어간다. 통로 사진이 펼쳐진 다음 근무 시간, 출발편, 매장 준비를 보여준다.

휴대폰 너비 780px 이하, 높이 540px 이상에서 화면 크기에 맞춰 적용한다. 정보가 잘릴 수 있는 짧은 화면에서는 각 구간의 버튼으로도 내용을 확인할 수 있다. 시스템에서 동작 줄이기를 켜면 움직임과 자동 전환 대신 탭과 화살표를 쓴다. 기기 회전과 동작 줄이기 변경 시 이전 화면의 변형을 초기화한다.
