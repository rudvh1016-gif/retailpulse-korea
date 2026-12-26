export const panels = {
  overview:'공항 한눈에',briefing:'내 근무 브리핑',rhythm:'출발편 시간대 비교',weekday:'평일·주말 비교',
  terminal:'터미널 비교',holiday:'연휴 전후 비교',now:'공항현황 · 출국',arrivals:'공항현황 · 입국',
  flights:'공항현황 · 항공편',stores:'매장과 시설',history:'과거 여객 통계',concourse:'탑승동 현황',
  zones:'국가별 출발 구역',passengers:'국가별 출국 여객',country_period:'국가별 항공편 기간 비교',
  country_month:'국가별 항공편 월별 비교',prepare:'미리 준비',news:'관세·면세 소식',
  records:'여행 기록',more:'더보기',about:'서비스 소개',wait_guide:'출국장 대기 안내',month_guide:'월별 여객 안내',airport_close:'공항 마감 리포트',
};
export const uses = {
  terminal_t1:'제1터미널 선택',terminal_t2:'제2터미널 선택',terminal_all:'공항 전체 선택',
  terminal_concourse:'탑승동 선택',date_change:'조회 날짜 변경',language_change:'언어 변경',
  ahead_1:'다음 1시간 보기',ahead_3:'다음 3시간 보기',ahead_6:'다음 6시간 보기',
  store_search:'매장·시설 검색 시작',flight_list:'항공편 목록 펼치기',flight_search:'항공편 검색 시작',flight_detail:'개별 항공편 펼치기',
  allowance_lookup:'면세한도 국가 선택',country_sort:'목적지 정렬 변경',country_month_change:'항공편 비교 월 변경',
  country_quick_find:'변동이 큰 목적지 선택',zone_window:'출발 구역 시간대 변경',
  close_seen:'마감 카드 노출',close_daily:'전일 마감 열기',close_monthly:'월별 마감 열기',close_t2:'T2 통합 변화 직접 선택',
  close_hours:'마감 시간대별 여객 열기',close_text:'마감 보고 문구 보기',close_copy:'마감 보고 문구 복사 성공',
  flight_match:'항공편 검색 결과 있음',flight_empty:'항공편 검색 결과 없음',
  home_default:'공항 한눈에 기본 진입 후 첫 표시',
  nav_home:'공항 한눈에 직접 선택',
  nav_compare:'출발편 비교 직접 선택',
  nav_airport:'공항현황 직접 선택',
  nav_countries:'국가별 흐름 직접 선택',
  nav_prepare:'미리 준비 직접 선택',
  nav_more:'더보기 직접 선택',
  t2_option_seen:'T2 통합 선택지 노출',
  t2_ready:'T2 통합 출발편 비교 표시',
  t2_partial:'T2 통합 일부 수치 표시',
  t2_missing:'T2 통합 비교 자료 부족 안내',
  t2_error:'T2 통합 조회 오류 안내',
  t2_routes_seen:'T2 통합 구역별 노선 표 노출',
  t2_airlines_seen:'T2 통합 두 항공사 증감 노출',
  t2_text:'T2 통합 보고 문구 선택',
  t2_copy:'T2 통합 보고 문구 복사 성공',
  pwa_open:'설치형 웹으로 문서 열기',
};
export const shift = {
  shift_airport_view:'공항현황 바로가기 노출',shift_airport_click:'바로가기 누름',shift_from_airport:'공항현황에서 도착',
  shift_open:'브리핑 열기',shift_setup_shown:'첫 설정 화면 노출',shift_saved:'근무 조건 저장 성공',
  shift_save_failed:'근무 조건 저장 실패',shift_result:'결과 숫자 표시',shift_visible_3s:'결과 3초 연속 노출',
  shift_partial:'일부 자료만 표시',shift_unavailable:'결과 확인 불가',shift_date_missing:'날짜 확인 불가',
  shift_copied:'브리핑 복사 성공',shift_image_created:'이미지 생성 성공',shift_share_target_chosen:'공유 대상 선택',
  shift_share_cancelled:'공유 취소',shift_share_failed:'공유 실패',seller_visit_opt_in:'판매사원 자율 응답',
  seller_visit_airport:'공항현황에서 응답',seller_visit_home:'홈에서 응답',shift_seller_opt_in:'브리핑 안에서 응답',
  shift_seller_visible_3s:'패널 응답과 결과 노출 모두 해당',
};
export const other = {
  business_prep_viewed:'매장 준비 확인',business_prep_copied:'매장 준비 복사',business_prep_image_created:'매장 준비 이미지 생성',
  business_prep_share_target_chosen:'매장 준비 공유 대상 선택',business_hours_saved:'매장 근무시간 저장',
  business_hours_save_failed:'매장 근무시간 저장 실패',business_feeling_recorded:'매장 체감 기록',
  onboarding_started:'맞춤 설정 시작',role_selected:'역할 선택',location_selected:'지역 선택',interests_selected:'관심사 선택',
  briefing_preference_selected:'브리핑 설정 선택',onboarding_completed:'맞춤 설정 완료',briefing_viewed:'개인 브리핑 열기',
  briefing_helpful_yes:'도움이 됨',briefing_helpful_no:'도움이 안 됨',briefing_used_for_work_yes:'업무에 활용함',
  briefing_used_for_work_no:'업무에 활용 안 함',pwa_install_prompt_seen:'앱 설치 안내 노출',pwa_installed:'웹 앱 설치',
};
export const entry = {
  entry_kakao_link:'카카오용 링크',entry_team_link:'동료 공유용 링크',entry_qr_link:'매장 QR용 링크',
  entry_google_search:'구글 검색',entry_naver_search:'네이버 검색',entry_daum_search:'다음 검색',
  entry_bing_search:'빙 검색',entry_unknown:'출처 미확인',
};
export const finite = n => Number.isFinite(n) && n>=0;
export const ratio = (n,d) => finite(n) && finite(d) && d>0 ? n/d : null;
export function featureRows(events=[],previous=[]) {
  const current=new Map(events.map(r=>[r.key,r]));
  const prev=new Map(previous.map(r=>[r.key,r]));
  return Object.entries(panels).map(([id,label])=>{
    const view=current.get('kt_open_'+id);
    const seconds=current.get('kt_time_'+id)?.eventValue;
    const ten=current.get('kt_ten_'+id)?.eventCount;
    const count=view?.eventCount;
    return {id,label,users:view?.totalUsers,count,seconds,
      average:ratio(seconds,count),ten,retained:ten<=count?ratio(ten,count):null,
      before:prev.get('kt_open_'+id)?.eventCount};
  }).filter(r=>finite(r.count)||finite(r.seconds)||finite(r.ten)||finite(r.before));
}
export function namedRows(events=[],names,prefix='') {
  return Object.entries(names).flatMap(([key,label])=>{
    const row=events.find(r=>r.key===prefix+key);
    return row ? [{...row,label}] : [];
  });
}
const columns={
  key:['이벤트이름','eventname'],eventCount:['이벤트수','eventcount'],
  totalUsers:['총사용자수','총사용자','전체사용자수','totalusers'],eventValue:['이벤트값','eventvalue'],
};
// RFC 4180 quotes, BOM, Korean and English GA4 exports, including metadata.
// Accept one aggregate row per event. Never sum user counts from split rows.
function records(text,sep) {
  const rows=[];
  let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if (c==='"') {
      if (quoted && text[i+1]==='"') {cell+='"';i++;}
      else quoted=!quoted;
    } else if (!quoted && (c===sep || c==='\n')) {
      row.push(cell.trim());cell='';
      if (c==='\n') {rows.push(row);row=[];}
    } else cell+=c;
  }
  if (quoted) throw Error('따옴표가 닫히지 않았습니다. CSV 원본을 다시 선택해 주세요.');
  if (cell || row.length) rows.push([...row,cell.trim()]);
  return rows;
}
export function parseEvents(text) {
  const clean=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n');
  const header=clean.split('\n').find(line=>!line.startsWith('#') && /이벤트\s*이름|event\s*name/i.test(line));
  if(!header) throw Error('‘이벤트 이름’ 열이 있는 GA4 이벤트 보고서를 선택해 주세요.');
  const rows=records(clean,header.includes('\t')?'\t':',');
  let index,period;
  const events=new Map(), dates=[];
  for (const row of rows) {
    if (row[0]?.startsWith('#')) {
      const match=row.join(' ').match(/(?:시작일|종료일|start date|end date)\D*(\d{4})-?(\d\d)-?(\d\d)/i);
      if (match) dates.push(match.slice(1).join('-'));
      continue;
    }
    const fields=row.map(s=>s.toLowerCase().replace(/\s/g,''));
    if (fields.some(s=>columns.key.includes(s))) {
      if(index) throw Error('비교 기간을 끄고 한 기간만 내보내 주세요.');
      index=Object.fromEntries(Object.entries(columns).map(([k,list])=>[k,fields.findIndex(s=>list.includes(s))]));
      if(index.eventCount<0) throw Error('이벤트 수 열이 필요합니다.');
      continue;
    }
    if (!index) continue;
    const key=row[index.key];
    if (!key || !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) || /^(total|totals)$/i.test(key)) continue;
    if (events.has(key)) throw Error('이벤트가 여러 행으로 나뉘어 있습니다. 기간은 하나, 행은 이벤트 이름만 선택해 주세요.');
    const number=field=>{
      const v=row[index[field]];
      if (!v || v==='—' || v==='-') return null;
      if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v)) throw Error('숫자 형식을 확인해 주세요. 이벤트 수와 값은 숫자여야 합니다.');
      const n=Number(v.replaceAll(',',''));
      if (!finite(n) || (field!=='eventValue' && !Number.isSafeInteger(n))) throw Error('횟수와 사용자 수는 정수로 내보내 주세요.');
      return n;
    };
    const eventCount=number('eventCount');
    if (eventCount!==null) events.set(key,{key,eventCount,totalUsers:number('totalUsers'),eventValue:number('eventValue')});
  }
  if (!events.size) throw Error('집계된 이벤트 행을 찾지 못했습니다.');
  if (dates.length===2) period={startDate:dates[0],endDate:dates[1]};
  const warnings=['선택한 CSV 한 파일의 집계입니다. 기간과 속성은 원본을 확인하세요.'];
  if (index.totalUsers<0) warnings.push('총 사용자 열이 없어 사람 수는 확인할 수 없습니다.');
  if (index.eventValue<0) warnings.push('평균 시간을 보려면 GA4 탐색에 이벤트 값을 추가해 주세요.');
  return {events:[...events.values()],period,warnings};
}

// Fixed event rows stay visible even if a whole day has no result.
export function integrationRows(events=[]) {
  return ['close_seen','airport_close','t2_option_seen','close_t2','t2_ready','t2_partial',
    't2_missing','t2_error','t2_routes_seen','t2_airlines_seen','t2_text','t2_copy'].map(id=>{
    const key=id==='airport_close'?'kt_open_airport_close':'kt_use_'+id;
    const row=events.find(item=>item.key===key);
    return {key,label:id==='airport_close'?'마감 리포트 열기':uses[id],
      users:row?.totalUsers??null,count:row?.eventCount??null};
  });
}
export function comparableScreens(rows) {
  return rows.filter(r=>r.id!=='overview' && r.count>=30 && r.users>=5);
}
export function usageChecks(events=[],period) {
  const get=key=>events.find(row=>row.key===key);
  const panel=get('shift_open'), visible=get('kt_open_briefing');
  const match=get('kt_use_flight_match')?.eventCount;
  const empty=get('kt_use_flight_empty')?.eventCount;
  const classified=finite(match)&&finite(empty)?match+empty:null;
  const search=get('kt_use_flight_search'),start=search?.eventCount;
  const fullDays=period?.startDate>'2026-12-25' && period.endDate>=period.startDate;
  const usable=fullDays && finite(start) && finite(classified) && classified<=start;
  return {
    panel,visible,classified,emptyRate:usable?ratio(empty,classified):null,
    resultNote:!fullDays?'집계 시작일이 포함됐거나 날짜를 확인할 수 없어 비율을 보류해요.'
      :!finite(start)||!finite(classified)?'시작 또는 결과 기록이 빠져 비율을 보류해요.'
      :classified>start?'결과 합계가 검색 시작보다 많아 집계를 확인해 주세요.'
      :classified<30||!(search?.totalUsers>=5)?'아직 더 지켜봐요.'
      :'결과가 확인된 검색만 포함합니다. 차이를 검색 실패로 해석하지 마세요.',
    briefingNote:!finite(panel?.eventCount)||!finite(visible?.eventCount)
      ? '일부 기록을 확인할 수 없어요. 별도 동의 여부와 두 기록의 수집 상태를 확인하세요.'
      : '두 횟수는 겹칠 수 있어요. 차이를 누락 인원으로 계산하지 않습니다.',
  };
}
