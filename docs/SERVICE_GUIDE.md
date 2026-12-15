# 코리테일 서비스 소개

한국어 홈 첫 방문에 public/service-guide.html을 열며 기록은 기기와 브라우저별로 저장한다. 공유한 상세 경로와 날짜, 탭, 해시, 기존 공지 숨김 선택은 유지한다. 코리는 public/kori-welcome.webp 원본을 사용한다.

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
