import type { storageSplit } from '../lib/d1-maintenance-guard';

const destinations = {
  primary: '주 저장소 · 공항 실시간 자료와 조회 원본',
  congestion: '혼잡도 · T1·T2 출국장',
  flights: '항공편 · 출발편 구성 이력',
  passengerForecast: '여객 예보 · 공식 통계 이력',
  weather: '날씨 · 수집 작업 이력',
};

export function storageSummary(split: ReturnType<typeof storageSplit>) {
  const mb = (bytes: number) => (bytes / 1_000_000).toFixed(2);
  return [
    '### D1 저장 경로 · 작업 전',
    '',
    `계정 ${split.databaseCount}개 합계 ${mb(split.accountUsedBytes)} MB · ${destinations[split.largest.role]}에 계정 사용량의 ${split.largest.accountSharePercent}% 저장`,
    '',
    '| 경로 | 사용 MB | 비율 | 500 MB까지 | 경고 단계 |',
    '| --- | ---: | ---: | ---: | --- |',
    ...split.stores.map(store =>
      `| ${destinations[store.role]} | ${mb(store.listedBytes)} | ${store.fillPercent}% | ${mb(store.remainingBytes)} MB | ${store.level}${store.archiveStop ? ' · 이관 중단' : ''} |`),
    '',
    `- 이력 보관 한도 각 420 MB · 중단 대상 제외 잔여 합계 ${mb(split.archiveHeadroomBytes)} MB${split.belowArchiveReserve ? ' · 1 GB 미달' : ''}`,
    `- 기본 경로 외 ${split.unassignedCount}개 · 총 ${mb(split.unassignedBytes)} MB · 최고 경고 단계 ${split.unassignedLevel} · 추가 역할별 검증은 ADDITIONAL_D1_ROLES 결과 참조`,
    '- 항공편과 승객 예보는 복사 후 원본 유지 · 만료 날씨는 검증한 날짜만 이동 · 실제 확보량은 작업 후 크기로 확인',
    '',
  ].join('\n') + '\n';
}
