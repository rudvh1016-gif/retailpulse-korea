// Local Korean report editor. No field is sent to an API or put in a URL.
window.createShiftWriter = function (sendable) {
  'use strict';
  const el = id => document.getElementById(id);
  const root = el('writer'), mode = el('writer-kind');
  const choices = ['peak','daily','subtotal','compare'];
  const phrases = [
    '교대 전 변경된 탑승구를 확인해 주세요.',
    '포장재와 쇼핑백 수량을 확인해 주세요.',
    '진열대 빈자리와 대체 상품을 확인해 주세요.',
    '다음 피크 전 응대 인원 조정을 검토해 주세요.',
    '추가 입고 가능 일정 확인을 요청드립니다.'
  ];
  const keys = {team:'koretail-writer-team-v1', office:'koretail-writer-office-v1'};
  const cache = new Map();
  let context = '', source = null, draft = null;
  const fields = ['situation','action','request'];
  const status = message => { el('writer-status').textContent = message; };
  const clip = (value,n) => typeof value === 'string' ? value.slice(0,n) : '';
  function load(kind) {
    const saved = {title:kind === 'office' ? '공항 매장 근무 보고' : '다음 조 인계', fixed:'',
      choices:kind === 'office' ? ['daily','peak','compare'] : ['peak'], entries:{}, enabled:false};
    try {
      const raw = localStorage.getItem(keys[kind]);
      if (!raw) return saved;
      const v = JSON.parse(raw);
      if (v?.version !== 1 || !Array.isArray(v.choices) || !v.entries || typeof v.entries !== 'object') throw new Error();
      saved.choices = choices.filter(key=>v.choices.includes(key));
      saved.title = clip(v.title,40);
      saved.fixed = clip(v.fixed,140);
      saved.entries = v.entries;
      saved.enabled = true;
    } catch { status('기기 저장본을 열 수 없습니다. 현재 화면에서만 편집합니다.'); }
    return saved;
  }
  function write() {
    try {
      localStorage.setItem(keys[mode.value],JSON.stringify({...draft,version:1}));
      draft.enabled = true;
      status('이 기기에 저장했습니다. 변경하면 자동 저장됩니다.');
    } catch {
      draft.enabled = false;
      status('저장하지 못했습니다. 이 화면을 떠나기 전에 공유할 내용을 확인하세요.');
    }
    el('writer-save').hidden = draft.enabled;
  }
  function preview() {
    if (!source) { el('writer-preview').textContent='';sendable('');return; }
    if (mode.value === 'basic') { sendable(source.basic);return; }
    const lines = ['['+(el('writer-title').value.trim() || 'KORETAIL')+']', source.date,
      ...choices.filter(k=>el('writer-'+k).checked).map(k=>source[k]),
      source.basis,el('writer-fixed').value.trim()];
    for (const id of fields) {
      const value = el('writer-'+id).value.trim();
      if (value) lines.push('\n■ '+el('label-'+id).textContent, value);
    }
    const text = lines.filter(Boolean).join('\n');
    el('writer-preview').textContent = text;
    const over = text.length > 1200;
    el('writer-length').textContent = over ? '1,200자를 초과했습니다. 문구를 줄여 주세요.' : text.length+' / 1,200자';
    sendable(over ? '' : text);
  }
  function switchMode() {
    el('writer-form').hidden = mode.value === 'basic';
    el('writer-confirm').hidden = true;
    status('');
    if (mode.value !== 'basic') {
      if (!cache.has(mode.value)) cache.set(mode.value,load(mode.value));
      draft = cache.get(mode.value);
      el('writer-title').value = draft.title;
      el('writer-fixed').value = draft.fixed;
      for (const k of choices) el('writer-'+k).checked = draft.choices.includes(k);
      const entry = draft.entries[context];
      for (const k of fields) el('writer-'+k).value = clip(entry?.[k],160);
      el('label-request').textContent = mode.value === 'office' ? '본사 요청 사항' : '다음 조 확인 사항';
      el('writer-save').hidden = draft.enabled;
      if (draft.enabled) status('이 기기에 자동 저장 중입니다.');
    }
    preview();
  }
  function edit() {
    if (!draft || mode.value === 'basic') return;
    draft.title = el('writer-title').value;
    draft.fixed = el('writer-fixed').value;
    draft.choices = choices.filter(k=>el('writer-'+k).checked);
    const entry = Object.fromEntries(fields.map(k=>[k,el('writer-'+k).value]));
    if (Object.values(entry).some(Boolean)) draft.entries[context] = entry;
    else delete draft.entries[context];
    el('writer-confirm').hidden = true;
    if (draft.enabled) write();
    preview();
  }
  mode.addEventListener('change',switchMode);
  el('writer-form').addEventListener('input',edit);
  el('writer-save').addEventListener('click',write);
  el('writer-remove').addEventListener('click',()=>{el('writer-confirm').hidden=false;});
  el('writer-cancel').addEventListener('click',()=>{el('writer-confirm').hidden=true;});
  el('writer-delete').addEventListener('click',()=>{
    try { localStorage.removeItem(keys[mode.value]); } catch { status('기기에서 삭제하지 못했습니다.');return; }
    cache.delete(mode.value);switchMode();status('이 양식과 해당 날짜별 기록을 삭제했습니다.');
  });
  for (const phrase of phrases) {
    const button = document.createElement('button');
    button.type='button';button.textContent=phrase;
    button.addEventListener('click',()=>{
      const area=el('writer-request');
      if (area.value.split('\n').includes(phrase)) return;
      const next=[area.value,phrase].filter(Boolean).join('\n');
      if (next.length>area.maxLength) {status('확인 사항은 160자까지 입력할 수 있어요.');return;}
      area.value=next;edit();
    });
    el('writer-phrases').append(button);
  }
  return {
    update(info) {
      root.hidden = !info?.ko;
      source=info;
      if (!info) { preview();return; }
      if (context!==info.key || !info.ko) {
        context=info.key; mode.value='basic'; switchMode();
      } else preview();
    },
    reset() {
      for (const key of Object.values(keys)) localStorage.removeItem(key);
      cache.clear(); draft=null;context='';source=null;mode.value='basic';
      for (const key of ['title','fixed',...fields]) el('writer-'+key).value='';
      switchMode();
    }
  };
};
