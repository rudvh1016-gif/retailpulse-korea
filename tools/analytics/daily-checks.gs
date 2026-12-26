// Optional server-side helper for the existing daily job. No cell writes,
// triggers, external URLs or per-user data. A caller must supply its own day.
function koretailDailyChecks_(expectedDay) {
  const day=Utilities.formatDate(new Date(Date.now()-86400000),'Asia/Seoul','yyyy-MM-dd');
  const checks={
    kt_use_flight_search:'검색 시작', kt_use_flight_match:'결과 있음', kt_use_flight_empty:'결과 없음',
    kt_open_briefing:'브리핑 화면 열기', shift_open:'브리핑 열기 행동', shift_visible_3s:'브리핑 3초 표시',
  };
  const closing={
    kt_use_close_seen:'마감 리포트 카드 노출', kt_open_airport_close:'마감 리포트 열기',
    kt_use_close_t2:'T2 통합 변화 직접 선택',
  };
  const extra={
    kt_open_overview:'공항 한눈에 · 자동 표시 포함',
    kt_use_home_default:'공항 한눈에 기본 진입 후 첫 표시',
    kt_use_nav_home:'공항 한눈에 직접 선택',
    kt_use_nav_compare:'출발편 비교 직접 선택',
    kt_use_nav_airport:'공항현황 직접 선택',
    kt_use_nav_countries:'국가별 흐름 직접 선택',
    kt_use_nav_prepare:'미리 준비 직접 선택',
    kt_use_nav_more:'더보기 직접 선택',
    kt_use_t2_option_seen:'T2 통합 선택지 노출',
    kt_use_t2_ready:'T2 통합 출발편 비교 표시',
    kt_use_t2_partial:'T2 통합 일부 수치 표시',
    kt_use_t2_missing:'T2 통합 비교 자료 부족 안내',
    kt_use_t2_error:'T2 통합 조회 오류 안내',
    kt_use_t2_routes_seen:'T2 통합 구역별 노선 표 노출',
    kt_use_t2_airlines_seen:'T2 통합 두 항공사 증감 노출',
    kt_use_t2_text:'T2 통합 보고 문구 선택',
    kt_use_t2_copy:'T2 통합 보고 문구 복사 성공',
    kt_use_pwa_open:'설치형 웹으로 문서 열기',
    pwa_install_prompt_seen:'앱 설치 안내 노출',
    pwa_installed:'웹 앱 설치',
    shift_saved:'근무 조건 저장 성공',
    shift_save_failed:'근무 조건 저장 실패',
    shift_result:'결과 숫자 표시',
    shift_partial:'일부 자료만 표시',
    shift_unavailable:'결과 확인 불가',
    shift_copied:'브리핑 복사 성공',
    shift_image_created:'이미지 생성 성공',
    shift_share_target_chosen:'공유 대상 선택',
    shift_share_cancelled:'공유 취소',
    shift_share_failed:'공유 실패',
    seller_visit_opt_in:'판매사원 자율 응답',
    shift_seller_visible_3s:'패널 응답과 결과 노출 모두 해당',
    entry_kakao_link:'카카오용 링크',
    entry_team_link:'동료 공유용 링크',
    entry_qr_link:'매장 QR용 링크',
    entry_google_search:'구글 검색',
    entry_naver_search:'네이버 검색',
    entry_daum_search:'다음 검색',
    entry_bing_search:'빙 검색',
    entry_unknown:'출처 미확인',
  };
  const names=Object.keys({...checks,...closing,...extra});
  const found=new Map();
  function output(reason) {
    function rows(group) {
      return Object.entries(group).map(([key,label])=>{
        const values=found.get(key);
        const hold=reason || (!found.has(key)?'기록 미확인':!values?'집계 보류':'');
        if (hold) return [label,'—','—',day,hold];
        const partial=day==='2026-12-25' && ['kt_use_flight_match','kt_use_flight_empty'].includes(key);
        return [label,values[0],values[1],day,partial?'수신 · 배포 후 일부':'수신'];
      });
    }
    return {checks:rows(checks),closing:rows(closing),extra:rows(extra)};
  }
  if (expectedDay!==day) return output('날짜 불일치');
  if (typeof AnalyticsData==='undefined') return output('연결 대기');
  const request={
    dateRanges:[{startDate:day,endDate:day}],
    dimensions:[{name:'date'},{name:'eventName'}],
    dimensionFilter:{filter:{fieldName:'eventName',inListFilter:{values:names,caseSensitive:true}}},
    metrics:[{name:'totalUsers'},{name:'eventCount'}],limit:1000,
  };
  try {
    const data=AnalyticsData.Properties.runReport(request,'properties/553077650');
    const meta=data.metadata || {}, rows=data.rows || [];
    if (meta.timeZone!=='Asia/Seoul') return output('날짜 불일치');
    if (meta.subjectToThresholding || meta.dataLossFromOtherRow || (meta.samplingMetadatas||[]).length ||
        (data.rowCount!=null && Number(data.rowCount)!==rows.length)) return output('집계 보류');
    for (const row of rows) {
      const [stamp,key]=(row.dimensionValues||[]).map(v=>v.value);
      if (stamp!==day.replace(/-/g,'')) return output('날짜 불일치');
      if (!names.includes(key)) return output('집계 보류');
      const values=(row.metricValues||[]).map(v=>v.value);
      const valid=!found.has(key) && values.length===2 && values.every(v=>
        (typeof v==='string' || typeof v==='number') && /^\d+$/.test(String(v)) && Number.isSafeInteger(Number(v))) && Number(values[0])<=Number(values[1]);
      found.set(key,valid?values.map(Number):null);
    }
    return output();
  } catch {
    return output('조회 실패');
  }
}
