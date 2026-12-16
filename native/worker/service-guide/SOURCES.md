# 코리테일 서비스 소개

iPhone과 Android에 포함되는 한국어 소개 화면이다. 앱에서 live.html을 처음 열면 소개 페이지로 이동하고, ‘한눈에 열기’를 누른 뒤에는 바로 근무 홈이 열린다. 더보기에서 다시 열거나 공개 소개 주소만 공유할 수 있다. 통로 사진 아래의 근무 브리핑은 예시로 터미널과 시간을 바꿔 보며 예보와 확인된 출발편, 업종별 준비 사항을 확인할 수 있다. 코리는 public/worker-preview/kori-welcome.webp 원본을 사용한다. 소개 확인 여부는 근무 설정과 다른 키에 저장한다. 이 예시는 API나 공유 기능에 입력하지 않는다.

매장 준비에서 뷰티, 패션, 주류, 담배, 식음료를 고르면 손님이 자주 묻는 질문 두 가지와 근무 전에 확인할 내용, 답변 예시가 나온다. 앱의 근무 설정은 바뀌지 않는다.

## 본사 보고 예시

내 근무 브리핑에서 ‘매장 준비’ 오른쪽의 네 번째 탭 ‘본사 보고’를 누르면 같은 자리에서 공유 미리보기가 열린다. 기존 `#office` 링크도 이 탭을 연다. 앞에서 고른 근무지·시간과 분리된 2026년 12월 16일 T2 보고서 예시다. 인천국제공항공사 운항 자료 18시 28분 수집 기준으로 출발 예정 224편, 09시부터 10시까지 28편이다. 비교 기준은 12월 9일 245편과 11월 30일분 일평균 242.4편이다. 출발 목적지는 승객 국적과 구분한다.

목적지와 비교 자료는 기본으로 보인다. 현장 메모를 선택하면 쇼핑백 보충과 입고일 요청 예문이 추가된다. ‘공유 문구 보기’는 선택한 내용으로 실제 본사 보고의 문구 형식을 보여 준다. 복사할 때 예시라고 표시하며 저장된 보고서와 근무 설정은 읽거나 쓰지 않는다. 전송과 이미지 저장은 실제 웹 브리핑의 ‘직원에게 공유 → 본사 보고’에서 진행한다.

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
