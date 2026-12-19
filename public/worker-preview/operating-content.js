// Dated public KORETAIL records. All clock labels in the interface use Asia/Seoul.
window.KORETAIL_OPERATIONS = {
  "snapshotDate": "2026-12-04",
  "timeZone": "Asia/Seoul",
  "forecast": {
    "asOf": "2026-12-04T13:26:46.499Z",
    "days": {
      "2026-12-04": {
        "T1": {
          "values": [
            931,
            354,
            87,
            190,
            937,
            2509,
            3061,
            4033,
            4728,
            3887,
            3716,
            3546,
            3183,
            3193,
            2641,
            2662,
            2751,
            2612,
            2721,
            2404,
            1658,
            1189,
            1308,
            702
          ],
          "retrievedAt": "2026-12-03T22:42:48.485Z",
          "total": 55003,
          "coverage": "COMPLETE"
        },
        "T2": {
          "values": [
            0,
            0,
            12,
            137,
            829,
            2881,
            4404,
            4213,
            3082,
            2279,
            2452,
            2351,
            2005,
            2058,
            1928,
            1718,
            2417,
            2928,
            2431,
            1731,
            724,
            453,
            200,
            4
          ],
          "retrievedAt": "2026-12-03T21:42:54.392Z",
          "total": 41237,
          "coverage": "COMPLETE"
        }
      },
      "2026-12-05": {
        "T1": {
          "values": [
            918,
            248,
            54,
            179,
            1091,
            2884,
            3061,
            4219,
            4846,
            4160,
            4080,
            3823,
            3149,
            3036,
            2262,
            2314,
            2720,
            2905,
            2875,
            2331,
            1419,
            1296,
            1395,
            484
          ],
          "retrievedAt": "2026-12-03T15:42:45.939Z",
          "total": 55749,
          "coverage": "COMPLETE"
        },
        "T2": {
          "values": [
            0,
            0,
            12,
            143,
            868,
            2955,
            4454,
            4274,
            3054,
            2251,
            2424,
            2156,
            2020,
            2122,
            2107,
            1881,
            2543,
            3105,
            2834,
            1851,
            828,
            608,
            221,
            4
          ],
          "retrievedAt": "2026-12-03T15:42:45.939Z",
          "total": 42715,
          "coverage": "COMPLETE"
        }
      }
    },
    "waits": {
      "T1": {
        "minutes": 26,
        "checkpoint": "3W",
        "observedAt": "2026-12-04T22:07:00+09:00",
        "precision": "minute"
      },
      "T2": {
        "minutes": 6,
        "checkpoint": "1A·1B·1C·1D",
        "observedAt": "2026-12-04T22:09:00+09:00",
        "precision": "minute"
      }
    }
  },
  "items": {
    "departures": {
      "title": "출국장 예상 승객",
      "answer": "12월 4일 공항 전체 예보는 96,240명이에요. 가장 많은 시간은 07:00–08:00로 8,246명이었어요.",
      "period": "2026.12.04 하루 · 출국장 예상 · T1 07:42 / T2 06:42 KST 수집",
      "note": "탑승동 이용객은 T1에서 출국 수속합니다. 환승 보안검색 예보에는 따로 집계된 10,368명이 있어요. 두 예보의 중복 여부는 확인되지 않았습니다.",
      "rows": [
        {
          "label": "T1 예상",
          "value": "55,003명 · 탑승동 포함"
        },
        {
          "label": "T1 최고 시간",
          "value": "08:00–09:00 · 4,728명"
        },
        {
          "label": "T2 예상",
          "value": "41,237명"
        },
        {
          "label": "T2 최고 시간",
          "value": "06:00–07:00 · 4,404명"
        },
        {
          "label": "지난주 금요일",
          "value": "11월 27일 101,816명"
        }
      ],
      "links": [
        {
          "label": "시간대별 공식 예보",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04#airport-forecast-title"
        },
        {
          "label": "내 근무시간으로 보기",
          "url": "https://koretaildata.com/ko?insight=briefing"
        }
      ]
    },
    "queues": {
      "title": "출국장 대기",
      "answer": "12월 4일 밤 T1 3번 서쪽의 대기는 26분이었어요. T2에서는 1번 출국장의 네 곳이 6분으로 같았어요.",
      "period": "지난 관측 · 2026.12.04 · T1 22:07 / T2 22:09 KST",
      "note": "출국장·보안검색·출국심사 소요시간을 합친 값이며 일부는 추정치예요. 탑승동은 T1 출국장 자료를 봅니다. 현재 대기는 원문에서 갱신 시각과 함께 확인하세요.",
      "rows": [
        {
          "label": "T1 출국장 3W",
          "value": "26분 · 대기 158명"
        },
        {
          "label": "T1 출국장 3E",
          "value": "16분 · 대기 72명"
        },
        {
          "label": "T2 1A·1B·1C·1D",
          "value": "각 6분"
        },
        {
          "label": "자료 갱신",
          "value": "약 15분 간격 · 20분 초과 시 지난 관측"
        }
      ],
      "links": [
        {
          "label": "출국장별 대기 확인",
          "url": "https://koretaildata.com/ko/airport?terminal=all#airport-checkpoints-title"
        },
        {
          "label": "T1 공식 대기 자료",
          "url": "https://www.data.go.kr/data/15148225/openapi.do"
        },
        {
          "label": "T2 공식 대기 자료",
          "url": "https://www.data.go.kr/data/15161098/openapi.do"
        }
      ]
    },
    "gates": {
      "title": "동·서편과 탑승구",
      "answer": "10:00–11:00에 공항 전체 출발 예정편이 46편으로 가장 많았어요. 이 시간 T2 서편에는 12편이 배정됐어요.",
      "period": "2026.12.04 출발 예정 · 19:36 KST 수집",
      "note": "서편·중앙·동편은 탑승구 위치와 예정 출발시각으로 구분합니다. 탑승구 배정은 바뀔 수 있어요.",
      "rows": [
        {
          "label": "10–11시 T1 본관",
          "value": "서 5 · 중앙 2 · 동 4편"
        },
        {
          "label": "10–11시 탑승동",
          "value": "서 4 · 중앙 4 · 동 5편"
        },
        {
          "label": "10–11시 T2",
          "value": "서 12 · 중앙 2 · 동 8편"
        },
        {
          "label": "하루 탑승구별 예시",
          "value": "탑승동 122번 7편 · T2 252번 6편 · T1 14번 6편"
        }
      ],
      "links": [
        {
          "label": "구역별 출발편과 게이트",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04#airport-departure-model-slot"
        },
        {
          "label": "공항공사 공식 지도",
          "url": "https://www.airport.kr/geomap/ap_ko/view.do"
        }
      ]
    },
    "windows": {
      "title": "앞으로 1·3·6시간 출발편",
      "answer": "12월 4일 밤 1시간 조회에서 탑승동 동편과 T2 서편이 각각 3편으로 가장 많았어요.",
      "period": "지난 조회 · 2026.12.04 22:22·22:24 KST · 예정 출발시각",
      "note": "조회 때 선택한 날짜의 자정까지만 집계돼요. 이날 밤 3시간과 6시간 선택 결과가 같은 이유예요.",
      "rows": [
        {
          "label": "1시간 · 22:22–23:22",
          "value": "공항 전체 10편 · 탑승동 동편과 T2 서편 각 3편"
        },
        {
          "label": "3시간 · 22:24–24:00",
          "value": "15편 중 T1 본관 서편 4편(27%)"
        },
        {
          "label": "6시간 · 22:24–24:00",
          "value": "15편 · 다음 날 예정편 미포함"
        },
        {
          "label": "목적지 예시",
          "value": "1시간 탑승동 동편은 중국·일본·싱가포르행 각 1편"
        }
      ],
      "links": [
        {
          "label": "시간 범위 바꾸기",
          "url": "https://koretaildata.com/ko?date=2026-12-04"
        },
        {
          "label": "구역별 항공편 보기",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04#airport-departure-model-slot"
        }
      ]
    },
    "terminalTrend": {
      "title": "터미널·요일별 비교",
      "answer": "11월과 12월 첫 3일을 비교하면 T2의 하루 평균 예정편은 256편에서 257편으로 늘었어요.",
      "period": "2026.11.01–30 30일 / 12.01–03 3일 · 편/일",
      "note": "집계된 날짜로 평균을 계산해요. 두 기간의 길이와 요일 구성이 달라 항공사 이전 효과를 이 수치만으로 정할 수 없어요.",
      "rows": [
        {
          "label": "T1 본관·탑승동",
          "value": "285 → 284편/일 · 표시값 반올림"
        },
        {
          "label": "T2",
          "value": "256 → 257편/일"
        },
        {
          "label": "공항 전체",
          "value": "540 → 541편/일"
        },
        {
          "label": "별도 4주 요일 비교",
          "value": "11.06–12.03 · 평일 538편/일, 토·일 549편/일"
        }
      ],
      "links": [
        {
          "label": "기간·터미널 비교",
          "url": "https://koretaildata.com/ko?insight=terminal"
        },
        {
          "label": "평일·주말 비교",
          "url": "https://koretaildata.com/ko?insight=weekday"
        },
        {
          "label": "출발편 시간대 비교",
          "url": "https://koretaildata.com/ko?insight=rhythm"
        },
        {
          "label": "휴일 기간 비교",
          "url": "https://koretaildata.com/ko?insight=holiday"
        }
      ]
    },
    "monthly": {
      "title": "월별 출발 여객 실적",
      "answer": "코리테일에 저장된 10월 인천공항 출발 여객은 3,413,398명이에요. 9월보다 하루 평균 6% 늘었어요.",
      "period": "공항공사 월 실적 · 2026년 9월→10월 · 11월 6일 수집",
      "note": "12월 4일 확인한 운영 화면의 최근 저장월은 10월입니다. 11월 예정편과 예상 인원은 별도 자료예요. 나라 이름은 노선의 상대 공항을 뜻합니다.",
      "rows": [
        {
          "label": "9월 합계 · 30일",
          "value": "3,123,275명"
        },
        {
          "label": "10월 합계 · 31일",
          "value": "3,413,398명"
        },
        {
          "label": "하루 평균 출발 여객",
          "value": "104,109명 → 110,110명"
        },
        {
          "label": "10월 일본행·중국행",
          "value": "979,753명 · 699,543명"
        },
        {
          "label": "10월 베트남행",
          "value": "297,187명"
        }
      ],
      "links": [
        {
          "label": "국가별 월 실적 보기",
          "url": "https://koretaildata.com/ko/airport-countries?mode=passengers#airport-route-passengers"
        },
        {
          "label": "인천공항공사 10월 통계",
          "url": "https://www.airport.kr/fsmFsn/co_ko/statisticCategoryOfLocal.do?stYear=2026&stMonth=10&edYear=2026&edMonth=10"
        }
      ]
    },
    "routes": {
      "title": "목적지별 출발편",
      "answer": "12월 4일 예정편은 일본행 165편, 중국행 123편, 베트남행 45편이었어요.",
      "period": "2026.12.04 예정편 · 19:36 KST 수집 · 공항 전체",
      "note": "비율은 하루 전체 예정편 555편 기준이에요. 게이트 기준 항공편, 목적지별 여객 월 실적, 탑승객 국적은 서로 다른 자료예요.",
      "rows": [
        {
          "label": "일본행",
          "value": "165편 · 30%"
        },
        {
          "label": "중국행",
          "value": "123편 · 22%"
        },
        {
          "label": "베트남행",
          "value": "45편 · 8%"
        },
        {
          "label": "미국행",
          "value": "39편 · 7% · 11월 일평균 34.8편"
        },
        {
          "label": "태국행",
          "value": "20편 · 4%"
        }
      ],
      "links": [
        {
          "label": "국가별 출발 구역",
          "url": "https://koretaildata.com/ko/airport-countries?mode=zones&building=all&date=2026-12-04#airport-zone-countries"
        },
        {
          "label": "국가별 항공편 비교",
          "url": "https://koretaildata.com/ko/airport-countries?mode=flights"
        },
        {
          "label": "국가별 월 여객 실적",
          "url": "https://koretaildata.com/ko/airport-countries?mode=passengers#airport-route-passengers"
        }
      ]
    },
    "calendar": {
      "title": "국가별 휴일과 준비 일정",
      "answer": "12월 7일은 태국 금융기관의 대체휴일이고, 8일은 우즈베키스탄 헌법의 날이에요.",
      "period": "2026.12.07–08 · 각 국가 현지 날짜",
      "note": "금융기관에만 적용되는 일정과 전국 공휴일의 범위를 구분했어요. 휴일만으로 공항 이용객의 출발 날짜를 정할 수 없어요.",
      "rows": [
        {
          "label": "태국 · 12월 7일",
          "value": "국왕 탄생일·국경일·아버지의 날 대체휴일 · 금융기관"
        },
        {
          "label": "우즈베키스탄 · 12월 8일",
          "value": "헌법의 날 · 전국 공휴일"
        },
        {
          "label": "조회 범위",
          "value": "국가·지역별 달력과 다가오는 90일 일정"
        }
      ],
      "links": [
        {
          "label": "국가별 전체 달력",
          "url": "https://koretaildata.com/ko/airport-prepare"
        },
        {
          "label": "태국 중앙은행 일정표",
          "url": "https://www.bot.or.th/content/dam/bot/fipcs/documents/FPG/2568/ThaiPDF/25680162.pdf"
        },
        {
          "label": "우즈베키스탄 정부 안내",
          "url": "https://gov.uz/en/izboskan/news/view/191235"
        }
      ]
    },
    "allowance": {
      "title": "도착국 반입 한도",
      "answer": "도착 국가와 들고 가는 품목을 먼저 선택하세요. 나라별로 나이·거주지·직전 출발지 등 확인할 조건이 달라요.",
      "period": "코리테일 12개 국가·지역 가이드 · 2026.12.04 조회",
      "note": "저장된 안내에는 국가별 확인일이 붙어요. 손님에게 금액이나 수량을 안내하기 전 도착국 세관의 적용 조건을 확인하세요.",
      "rows": [
        {
          "label": "중국 본토",
          "value": "거주지·직전 출발지·나이·최근 입국 횟수"
        },
        {
          "label": "일본",
          "value": "일반 여행자 개인 사용 물품·나이"
        },
        {
          "label": "전체 조회",
          "value": "중국 본토·일본·베트남·태국·미국·대만 외 6개 국가·지역"
        }
      ],
      "links": [
        {
          "label": "도착국과 품목 선택",
          "url": "https://koretaildata.com/ko/airport-prepare#arrival-allowances"
        },
        {
          "label": "일본 세관 안내",
          "url": "https://www.customs.go.jp/kaigairyoko/menzei.htm"
        },
        {
          "label": "중국 재정부 공식 문서",
          "url": "https://gss.mof.gov.cn/gzdt/zhengcefabu/202411/P020241129682518318359.pdf"
        }
      ]
    },
    "exchange": {
      "title": "신라 인터넷면세점 환율",
      "answer": "12월 4일 신라 인터넷면세점에서 확인한 환율은 1달러당 1,326.10원이에요.",
      "period": "2026.12.04 21:53 KST 확인 · USD 1 기준",
      "note": "인터넷점 표시 환율입니다. 최근 7일 조회 범위에서 확인된 날짜만 표시하며, 공항 매장 결제 환율은 각 매장 기준을 확인하세요.",
      "rows": [
        {
          "label": "12월 3일",
          "value": "1,324.70원"
        },
        {
          "label": "12월 4일",
          "value": "1,326.10원"
        },
        {
          "label": "직전 확인일과 차이",
          "value": "달러당 +1.40원"
        },
        {
          "label": "최근 7일",
          "value": "공개 API에서 검증된 관측 2일"
        }
      ],
      "links": [
        {
          "label": "신라 인터넷면세점",
          "url": "https://www.shilladfs.com/estore/kr/ko/"
        },
        {
          "label": "코리테일 면세환율 기록",
          "url": "https://koretaildata.com/api/live/duty-free-exchange"
        }
      ]
    },
    "shopping": {
      "title": "외국인 쇼핑 보고서",
      "answer": "방한 여행자 조사에서 향수·화장품을 구매했다고 답한 비율은 75.3%, 로드숍에서 쇼핑했다고 답한 비율은 60.7%예요.",
      "period": "2026년 2분기 잠정치 · 전국 방한 외래관광객조사 · 중복응답",
      "note": "여행자 설문, 전국 외국인 카드 관광 지출, 판판면세점 6개 점포의 품목별 매출 구성은 기간과 모집단이 달라요.",
      "rows": [
        {
          "label": "구매 품목 · 4–6월",
          "value": "향수·화장품 75.3% · 식료품 56.9% · 의류 49.1%"
        },
        {
          "label": "쇼핑 장소 · 4–6월",
          "value": "로드숍 60.7% · 대형 쇼핑몰 40.7% · 시내 면세점 28.0%"
        },
        {
          "label": "1분기→2분기",
          "value": "대형 쇼핑몰 +2.6%p · 시내 면세점 △2.1%p"
        },
        {
          "label": "카드 관광 지출 · 1–9월",
          "value": "2025년 107,940억 원 → 2026년 159,416억 원"
        },
        {
          "label": "점포 구성 · 9월",
          "value": "판판 6개 점포 · T2 225번 뷰티 75.5%, T1 12번 식품 61.4%"
        }
      ],
      "links": [
        {
          "label": "구매 품목",
          "url": "https://koretaildata.com/shopping-report/#items"
        },
        {
          "label": "쇼핑 장소",
          "url": "https://koretaildata.com/shopping-report/#places"
        },
        {
          "label": "분기별 변화",
          "url": "https://koretaildata.com/shopping-report/#quarters"
        },
        {
          "label": "카드 결제 동향",
          "url": "https://koretaildata.com/shopping-report/#card-trends"
        },
        {
          "label": "판판 6개 점포",
          "url": "https://koretaildata.com/shopping-report/#store-case"
        },
        {
          "label": "외래관광객조사 원문",
          "url": "https://datalab.visitkorea.or.kr/site/portal/ex/bbs/View.do?bcIdx=311046&cbIdx=1127"
        }
      ]
    },
    "stores": {
      "title": "내 매장 운영 브리핑",
      "answer": "터미널과 영업시간을 고르면 준비할 일과 해당 시간대의 출발편을 볼 수 있어요.",
      "period": "2026.12.04 조회 · T1 등 선택 터미널·영업시간 기준",
      "note": "코리테일은 매장 영업시간과 공항 예보를 겹쳐 보여줘요. 특정 매장의 방문 인원이나 매출은 이 자료로 집계되지 않아요.",
      "rows": [
        {
          "label": "T1 본관 출발편 · 12월 4일",
          "value": "서편 78 · 중앙 9 · 동편 67편"
        },
        {
          "label": "위치가 확인된 동·서편",
          "value": "145편 중 서편 54%, 동편 46% · 중앙 제외"
        },
        {
          "label": "업종별 준비",
          "value": "뷰티·패션·주류·식음료 등 선택"
        },
        {
          "label": "근무자용 도구",
          "value": "내 조건 변경 · 7일·28일 전 비교 · 직원과 공유"
        }
      ],
      "links": [
        {
          "label": "T1 내 매장 운영 브리핑",
          "url": "https://koretaildata.com/ko/business?place=airport&terminal=T1"
        },
        {
          "label": "T2 내 매장 운영 브리핑",
          "url": "https://koretaildata.com/ko/business?place=airport&terminal=T2"
        },
        {
          "label": "업종별 공항 매장 가이드",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04#airport-industry-guide"
        }
      ]
    },
    "news": {
      "title": "관세·면세 공식 소식",
      "answer": "관세청의 발표 제목과 발행일을 확인하고, 필요한 소식만 공식 원문에서 볼 수 있어요.",
      "period": "2026.12.04 코리테일 게시 목록 확인 · 아래 날짜는 공식 발행일",
      "note": "공지에 시행일이 별도 표기되면 발행일과 함께 확인하세요.",
      "rows": [
        {
          "label": "11월 27일",
          "value": "인천공항세관 여행자통관지원요원 채용 공고"
        },
        {
          "label": "11월 2일",
          "value": "해외직구 악용사범 특별단속 발표"
        },
        {
          "label": "10월 29일",
          "value": "코리아 듀티프리 페스타 개막 발표"
        },
        {
          "label": "7월 2일",
          "value": "면세품 교환 이용객 편의 개선 발표"
        }
      ],
      "links": [
        {
          "label": "관세·면세 소식 전체",
          "url": "https://koretaildata.com/ko/airport-news#airport-news-main"
        },
        {
          "label": "관세청 페스타 발표",
          "url": "https://www.customs.go.kr/kcs/na/ntt/selectNttInfo.do?mi=2891&nttSn=10181545&nttSnUrl=2423e6ebc11453db6225b4f527aef4ba"
        },
        {
          "label": "관세청 교환 안내",
          "url": "https://www.customs.go.kr/kcs/na/ntt/selectNttInfo.do?nttSn=10168489&nttSnUrl=0f5da1192552535ef4de3e6864a7bdb8"
        }
      ]
    },
    "notices": {
      "title": "서비스 공지",
      "answer": "최근 운영 공지에는 근무시간 브리핑, 10월 출발 여객 실적, 외국인 쇼핑 보고서가 실렸어요.",
      "period": "운영 공지 표시일 2026.11.26 · 12.04 조회",
      "note": "기존 공지는 설정과 데이터 출처에서 다시 열 수 있어요.",
      "rows": [
        {
          "label": "내 근무 브리핑",
          "value": "저장한 근무시간 기준으로 내일 예상 출국객을 확인"
        },
        {
          "label": "10월 월 실적",
          "value": "국가별 출발 여객과 전월 일평균 비교"
        },
        {
          "label": "쇼핑 보고서",
          "value": "관광객 구매 품목·장소와 판판면세점 6개 매장 구성"
        }
      ],
      "links": [
        {
          "label": "기존 서비스 공지 열기",
          "url": "https://koretaildata.com/ko/more?place=airport&terminal=T1"
        },
        {
          "label": "근무 브리핑",
          "url": "https://koretaildata.com/ko?insight=briefing"
        },
        {
          "label": "쇼핑 보고서",
          "url": "https://koretaildata.com/shopping-report/"
        }
      ]
    },
    "about": {
      "title": "코리테일과 자료 출처",
      "answer": "인천공항에서 일하는 사람을 위해 시간대별 여객 예보, 출발편, 출국장 대기와 공식 안내를 모았어요.",
      "period": "공개 서비스 안내 · 2026.12.04 조회",
      "note": "기준 날짜·출처·수집 시각을 확인할 수 있어요. 공항 예보와 관측, 운항 예정, 월 실적을 구분해서 읽으세요.",
      "rows": [
        {
          "label": "시간",
          "value": "한국 표준시(KST) · 국가별 공휴일은 현지 날짜"
        },
        {
          "label": "비교",
          "value": "기간 길이가 다르면 실제 포함일 평균으로 계산"
        },
        {
          "label": "국가별 자료",
          "value": "노선의 목적지 국가 기준"
        },
        {
          "label": "설정",
          "value": "사용 방법·데이터 연결 상태·선택적 이용 통계"
        }
      ],
      "links": [
        {
          "label": "서비스 소개",
          "url": "https://koretaildata.com/ko/about"
        },
        {
          "label": "설정·데이터 출처",
          "url": "https://koretaildata.com/ko/more?place=airport&terminal=T1"
        }
      ]
    },
    "facilities": {
      "title": "매장·시설 위치와 이용 안내",
      "answer": "터미널과 매장 이름을 고르면 층·게이트·공식 등록 영업시간을 찾을 수 있어요.",
      "period": "공항공사 등록 시설 · 2026.12.04 코리테일 조회",
      "note": "운영시간은 시설 등록 기준입니다. 현재 입점·영업 여부와 주차 상황은 공식 안내에서 확인하세요.",
      "rows": [
        {
          "label": "구찌 · 신라면세점",
          "value": "T1 3층 면세구역 28번 탑승구 부근 · 등록 06:30–21:30"
        },
        {
          "label": "로에베 · 신라면세점",
          "value": "T1 3층 면세구역 25번 탑승구 부근 · 등록 06:30–21:30"
        },
        {
          "label": "시설 찾기",
          "value": "면세점·식당·카페·약국·환전·통신 등"
        },
        {
          "label": "이용 안내",
          "value": "주차장·세금 환급 수속 · 일반/면세구역 구분"
        }
      ],
      "links": [
        {
          "label": "T1 매장·시설·주차",
          "url": "https://koretaildata.com/ko/airport?terminal=T1&section=mystore"
        },
        {
          "label": "T2 매장·시설·세금 환급",
          "url": "https://koretaildata.com/ko/airport?terminal=T2&section=mystore"
        },
        {
          "label": "공항공사 공식 지도",
          "url": "https://www.airport.kr/geomap/ap_ko/view.do"
        }
      ]
    },
    "arrivals": {
      "title": "시간대별 예상 입국객",
      "answer": "12월 4일 예상 입국객은 95,497명이었어요. 가장 많은 시간은 17:00–18:00로 7,223명이었어요.",
      "period": "2026.12.04 하루 · 07:42 KST 수집 · 인천공항공사 입국 예보",
      "note": "입국 예보는 입국 절차를 이용할 것으로 예상한 인원이에요. 원문에서는 공항 현황의 ‘입국’을 선택하세요.",
      "rows": [
        {
          "label": "T1 하루",
          "value": "53,952명"
        },
        {
          "label": "T2 하루",
          "value": "41,545명"
        },
        {
          "label": "22:00–23:00",
          "value": "공항 전체 5,070명 예상"
        }
      ],
      "links": [
        {
          "label": "공항 현황에서 입국 선택",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04"
        }
      ]
    },
    "flights": {
      "title": "항공편·도시 검색",
      "answer": "12월 4일 수집된 출발 예정편은 555편이었어요. 항공편명이나 도시로 게이트·터미널을 찾을 수 있어요.",
      "period": "2026.12.04 예정 출발 · 19:36 KST 수집",
      "note": "자료를 수집한 뒤 탑승구·운항 상태가 달라질 수 있어요. 원문에서 ‘항공편’을 누른 뒤 출발·도착을 선택하세요.",
      "rows": [
        {
          "label": "탑승 건물별",
          "value": "T1 본관 154 · 탑승동 143 · T2 258편"
        },
        {
          "label": "운항사",
          "value": "대한항공 124 · 아시아나 61 · 제주항공 57편"
        },
        {
          "label": "수집 기록 예시",
          "value": "TK091 이스탄불 · 예정 00:05 · T1 서편 40번"
        },
        {
          "label": "검색 기준",
          "value": "출발·도착 / 동·서·중앙 / 편명·도시"
        }
      ],
      "links": [
        {
          "label": "공항 현황에서 항공편 선택",
          "url": "https://koretaildata.com/ko/airport?date=2026-12-04"
        },
        {
          "label": "탑승구 공식 지도",
          "url": "https://www.airport.kr/geomap/ap_ko/view.do"
        }
      ]
    }
  }
};

