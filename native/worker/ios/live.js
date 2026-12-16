(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const root = document.documentElement;
  const externalRate = root.hasAttribute('data-external-rate');
  const worker = window.KoretailWorkerData;
  const tabs = {work:'forecast', airport:'airport', countries:'countries-panel', guide:'guide'};
  const languages = ['ko', 'en', 'zh', 'ja'];
  const places = ['ALL', 'T1', 'CONCOURSE', 'T2'];
  const positions = ['any', 'landside', 'airside', 'gate'];
  const sectors = ['any', 'dutyFree', 'store', 'dining', 'service'];
  const prefKey = 'koretail-worker-preview-preferences-v1';
  const taskKey = 'koretail-iphone-checks-v1';
  const dayMs = 86_400_000;
  const isoDay = stamp => new Date(stamp).toISOString().slice(0, 10);
  const dateOf = offset => isoDay(Date.now() + 9 * 3_600_000 + offset * dayMs);
  const pad = n => String(n).padStart(2, '0');
  const clock = hour => pad(Math.floor(hour)) + (hour % 1 ? ':30' : ':00');
  const band = hour => clock(hour) + '–' + clock(hour + 1);
  const count = value => Number.isSafeInteger(value) && value >= 0;
  const node = (tag, text = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
  };
  const option = (text, value) => new Option(text, value);

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function storageError(key = 'notSaved') {
    $('warning').textContent = t(key);
    $('warning').hidden = false;
  }
  // The shared reader also uses this adapter so cache quota errors are visible.
  const storage = {
    getItem(key) {
      try { return localStorage.getItem(key); } catch { storageError(); return null; }
    },
    setItem(key, value) {
      try { localStorage.setItem(key, value); } catch { storageError(); }
    }
  };
  function validShift(s) {
    const pattern = /^(?:[01]\d|2[0-3]):(?:00|30)$/;
    return typeof s?.open === 'string' && typeof s.close === 'string' &&
      pattern.test(s.open) && (pattern.test(s.close) || s.close === '24:00') &&
      Number(s.close.slice(0, 2)) - Number(s.open.slice(0, 2)) - Number(s.open.endsWith('30')) >= 2;
  }
  function readSettings() {
    const value = read(prefKey);
    const legacy = read('koretail-business-v1');
    const old = legacy?.version === 1 && legacy.place === 'airport' && ['T1', 'T2'].includes(legacy.terminal);
    const place = places.includes(value?.place) ? value.place : old ? legacy.terminal : 'ALL';
    const shift = value ? value.shift : old ? legacy.hours : null;
    return {
      place, shift:validShift(shift) ? {open:shift.open, close:shift.close} : null,
      lang:languages.includes(value?.lang) ? value.lang : 'ko',
      sector:sectors.includes(value?.sector) ? value.sector : 'any',
      position:positions.includes(value?.position) ? value.position : 'any',
      configured:value?.configured ?? Boolean(old || value?.place)
    };
  }
  let settings = readSettings();
  const t = key => window.KoretailStrings[key][languages.indexOf(settings.lang)];
  const number = value => value.toLocaleString(settings.lang);
  const people = value => number(value) + t('people');
  const stamp = iso => new Intl.DateTimeFormat(settings.lang, {
    timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }).format(new Date(iso));
  const checked = read(taskKey);
  let checks = checked && typeof checked === 'object' && !Array.isArray(checked) ? checked : {};
  let tab = 'work', activeDay, request, loaded, shareText;
  let summaryRequestedAt = 0, firstWaitExpiry = Infinity;
  let routeMonths = null, routeState = 'idle', expanded = false;
  let exchange = null, exchangeRequest = 0, exchangeDay, exchangeLoading = false, exchangeFailed = false;
  // A temporary lookup never changes the saved shift. Relative day choices
  // roll forward at KST midnight, while a calendar selection stays fixed.
  const writer = window.createShiftWriter(text => {
    if (text !== shareText) $('share-state').textContent = '';
    shareText = text;
    $('share').disabled = !text;
  });
  const filters = {};
  for (const key of Object.keys(tabs)) filters[key] = {place:settings.place, offset:0};
  const selected = () => filters[tab];
  const day = () => selected().date || dateOf(selected().offset);
  const scopeOf = place => place === 'CONCOURSE' ? 'T1' : place;
  const scopeText = place => t(place === 'ALL' ? 'allAirport' : place === 'T2' ? 'T2' : 't1Scope');
  const briefingShift = () => tab === 'guide' && !settings.configured ? {open:'06:00', close:'15:00'} : settings.shift;
  const shiftText = () => briefingShift() ? briefingShift().open + '–' + briefingShift().close : t('allDay');

  async function readApi(path, options = {}) {
    const bridge = window.webkit?.messageHandlers?.forecast;
    if (bridge) {
      const json = await bridge.postMessage(path);
      if (options.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      if (typeof json !== 'string') {
        const kind = ['offline','network','portal','server','limited'].includes(json?.failure) ? json.failure : 'invalid';
        throw Object.assign(new Error('Forecast unavailable'), {kind});
      }
      return {ok:true, json:() => JSON.parse(json)};
    }
    // Only the local preflight harness serves these files over HTTP.
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') throw Error('Bridge unavailable');
    return fetch(path, {...options, cache:'no-store'});
  }

  const links = {
    'web-links':[['work',''],['site','/airport'],['countries','/airport-countries'],['prepare','/airport-prepare'],['more','/more'],['about','/about']],
    'airport-links':[['site','/airport'],['arrivals','/airport?section=arrivals'],['departures','/airport?section=flights'],['facilities','/airport?section=mystore'],['rhythm','?insight=rhythm'],['trend','?insight=terminal']],
    'country-links':[['countries','/airport-countries'],['departures','/airport-countries?mode=flights'],['history','/airport?section=history'],['holidays','/airport-prepare#focus-holidays']],
    'guide-links':[['allowances','/airport-prepare#arrival-allowances'],['business','/business?place=airport'],['news','/airport-news']]
  };
  function localize() {
    root.lang = settings.lang;
    $('language').textContent = settings.lang.toUpperCase();
    all('[data-lang]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.lang === settings.lang)));
    all('[data-t]').forEach(el => { el.textContent = t(el.dataset.t); });
    all('[data-name]').forEach(el => el.setAttribute('aria-label', t(el.dataset.name)));
    $('search').placeholder = t('search') + '…';
    $('position').replaceChildren(...positions.map(v => option(t(v), v)));
    $('sector').replaceChildren(...sectors.map(v => option(t(v), v)));
    for (const [id, items] of Object.entries(links)) {
      $(id).replaceChildren(...items.map(([key, path]) => {
        const link = node('a', t(key));
        link.className = 'row external';
        link.href = 'https://koretaildata.com/' + settings.lang + path;
        return link;
      }));
    }
    $('share-state').textContent = '';
    renderExchange();
  }
  function renderHeader() {
    $('title').textContent = t(tab);
    document.title = t(tab) + ' · KORETAIL';
    for (const [name, id] of Object.entries(tabs)) $(id).hidden = tab !== name;
    for (const link of all('[data-tab]')) {
      if (link.dataset.tab === tab) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    $('filters').hidden = tab === 'guide';
    if (tab === 'work') $('home-sections').append($('waiting'), $('trend'), $('destinations'));
    if (tab === 'airport') $('airport-sections').append($('waiting'),$('trend'));
    if (tab === 'countries') $('flight-sections').prepend($('destinations'));
    const current = selected();
    root.dataset.place = current.place;
    const terminal = current.place === 'ALL' ? 'all' : current.place;
    $('quick-facilities').href = 'https://koretaildata.com/' + settings.lang + '/airport?section=mystore&terminal=' + terminal;
    const formatted = formatDay(day(), true);
    $('day-label').textContent = day().slice(0, 4) === dateOf(0).slice(0, 4) ? formatted : day();
    $('calendar-open').setAttribute('aria-label', t('date') + ' ' + day());
    $('quick-guide').setAttribute('aria-label', [t('guide'), day(), t(current.place)].join(' · '));
    all('[data-offset]').forEach(el => el.setAttribute('aria-pressed', String(day() === dateOf(Number(el.dataset.offset)))));
    all('button[data-place]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.place === current.place)));
    $('shift-label').textContent = settings.configured ? t('setup') + ' · ' + t(settings.place) : t('setup');
    $('shift-hours').textContent = shiftText();
  }

  function percentMagnitude(value) {
    const abs = Math.abs(value);
    return (abs > 0 && abs < 0.5 ? '<1' : number(Math.round(abs))) + '%';
  }
  function reportChange({label,value}) {
    if (!Number.isFinite(value)) return label + ' · ' + t('unknown');
    const direction = value > 0 ? ' ' + t('increase') : value < 0 ? ' ' + t('decrease') : '';
    return label + ' 대비 ' + percentMagnitude(value) + direction;
  }
  function change(value) {
    const item = node('span', t('unknown'));
    if (!Number.isFinite(value)) return item;
    const magnitude = percentMagnitude(value);
    const direction = value > 0 ? '+' : value < 0 ? '△ ' : '';
    const formatted = node('span', direction + magnitude);
    formatted.setAttribute('aria-hidden', 'true');
    const spoken = node('span', (value ? t(value > 0 ? 'increase' : 'decrease') + ' ' : '') + magnitude);
    spoken.className = 'sr';
    item.className = value > 0 ? 'up' : value < 0 ? 'down' : '';
    item.replaceChildren(formatted, spoken);
    return item;
  }
  function stat(label, value, detail) {
    const block = node('div'), dd = node('dd');
    dd.append(value);
    block.append(node('dt', label), dd);
    if (detail) block.append(node('small', detail));
    return block;
  }
  function comparison(scope, days) {
    const data = loaded?.summary?.airport?.periodComparisons?.[scope === 'ALL' ? 'all' : scope]?.[days]?.passengers;
    if (data?.baselineAt === isoDay(Date.parse(activeDay) - days * dayMs) && data.minPercent === data.maxPercent &&
        data.baselineMin > 0 && data.baselineMin === data.baselineMax) return data.minPercent;
    return null;
  }
  function schedule(scope) {
    const data = loaded?.summary?.airport?.scheduledBriefing;
    if (!data || data.serviceDateKst !== activeDay || data.basis !== 'OFFICIAL_DEPARTURE_SCHEDULE' ||
        data.capped !== false || !Array.isArray(data.scheduled)) return null;
    const rows = data.scheduled.filter(row => scope === 'ALL' || row?.terminal === scope);
    // Schedules have three distinct locations. Only passenger forecasts pool T1 and the concourse.
    const terminals = scope === 'ALL' ? ['T1','CONCOURSE','T2'] : [scope];
    if (rows.length !== terminals.length || !terminals.every(key => rows.some(row => row?.terminal === key)) ||
        !rows.every(row => count(row.flights) && Date.parse(row.retrievedAt) <= Date.now())) return null;
    const flights = rows.reduce((sum, row) => sum + row.flights, 0);
    if (!count(flights)) return null;
    return {flights, asOf:Math.min(...rows.map(row => Date.parse(row.retrievedAt)))};
  }
  const normalize = raw => raw.trim().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');
  const destinations = new Map();
  for (const [name, iata, country, en] of window.KoretailDestinations) {
    destinations.set(normalize(name), {iata, country, en});
    destinations.set(iata, {iata, country, en});
  }
  const formatDay = (date, weekday = false) => new Intl.DateTimeFormat(settings.lang, {
    timeZone:'Asia/Seoul', month:'short', day:'numeric', weekday:weekday ? 'short' : undefined
  }).format(new Date(date));
  const formatTime = iso => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11,16);
  const region = code => code ? new Intl.DisplayNames([settings.lang], {type:'region'}).of(code).split('(')[0] : t('unknown');
  let flights, flightRequest, expandedFlights = false, countryFilter;
  function readDepartures(data, date) {
    if (data?.mode !== 'live-flights' || data.serviceDateKst !== date || data.truncated !== false ||
        !['COLLECTED_FLIGHT_RECORDS','OFFICIAL_DEPARTURE_SCHEDULE'].includes(data.basis) ||
        !Array.isArray(data.flights) || !(Date.parse(data.retrievedAt) <= Date.now())) return null;
    const rows = new Map();
    for (const row of data.flights) {
      if (row?.direction !== 'departure') continue;
      const id = row.physicalFlightId;
      if (!id || !row.flightNumber || !Number.isFinite(Date.parse(row.scheduledAt)) ||
          isoDay(Date.parse(row.scheduledAt) + 9 * 3_600_000) !== date) return null;
      if (!rows.has(id) || Date.parse(row.retrievedAt) > Date.parse(rows.get(id).retrievedAt)) rows.set(id, row);
    }
    const entries = [...rows.values()].filter(row => row.status !== 'cancelled').map(row => {
      const label = String(row.airportCode || '').trim();
      const dest = destinations.get(normalize(label)) || destinations.get(label.toUpperCase());
      const gate = String(row.gate || '').trim();
      const terminal = row.terminal || (/^\d{3}$/.test(gate) && +gate >= 101 && +gate <= 132 ? 'CONCOURSE' : '');
      return {time:formatTime(row.scheduledAt), code:String(row.flightNumber), gate, terminal, label, ...dest};
    });
    entries.sort((a,b) => a.time.localeCompare(b.time) || a.code.localeCompare(b.code));
    return {date, entries, stamp:data.retrievedAt, basis:data.basis};
  }
  async function loadFlights(force) {
    const date = day();
    if (!force && (flights?.date === date || flightRequest?.date === date)) return renderFlights();
    flightRequest?.controller.abort();
    const controller = new AbortController();
    flightRequest = {date, controller};
    flights = null;
    renderFlights();
    try {
      const response = await readApi('/api/live/flights?date=' + date, {signal:controller.signal});
      const data = response.ok && await response.json();
      if (!controller.signal.aborted) flights = readDepartures(data, date);
    } catch { /* Never substitute a monthly passenger count for missing flights. */ }
    if (controller.signal.aborted) return;
    flightRequest = null;
    renderFlights();
  }
  function choices() {
    const place = selected().place;
    return flights?.date === day() ? flights.entries.filter(row => place === 'ALL' || row.terminal === place) : [];
  }
  function flightRows(list) {
    if (!list.length) return [node('p', flightRequest ? t('loading') : t('noFlight'))];
    return list.map(row => {
      const item = node('div');
      item.className = 'flight';
      const city = node('span', (settings.lang === 'ko' ? row.label : row.en || row.label) || t('unknown'));
      city.append(node('small', row.iata));
      const gate = node('span', places.includes(row.terminal) ? row.terminal === 'CONCOURSE' ? t('CONCOURSE') : row.terminal : t('unknown'));
      gate.append(node('small', t('gateName') + ' ' + (row.gate || t('unknown'))));
      item.append(node('b', row.time),node('span', row.code),city,gate);
      return item;
    });
  }
  function searchFlights() {
    const query = $('flightquery').value.trim().toUpperCase();
    const list = choices().filter(row => countryFilter !== null ? (row.country || '') === countryFilter :
      !query || [row.code, row.label, row.en, row.iata, row.country, region(row.country)].some(field => field?.toUpperCase().includes(query)));
    $('flight-caption').textContent = [formatDay(day()),t(selected().place),t('scheduled')].join(' · ');
    $('result-count').textContent = choices().length ? number(list.length) + t('flights') : '';
    $('flight-results').replaceChildren(...flightRows(list));
    $('flight-source').textContent = flights?.date === day() ? formatTime(flights.stamp) + ' KST · ' + t('flightNote') : '';
    $('flight-results').parentElement.scrollTop = 0;
  }
  function openSearch(code = null) {
    countryFilter = code;
    $('flightquery').placeholder = t('flightHint');
    $('flightquery').value = code === null ? '' : region(code);
    $('flight-sheet').showModal();
    if (flights?.date !== day() && flightRequest?.date !== day()) loadFlights(true);
    searchFlights();
    if (code === null) $('flightquery').focus();
  }
  // The current flight list and the official timetable are different snapshots.
  // Only display the observed list size when both stored reads agree on scope.
  function primaryFlightCount() {
    const place = selected().place;
    const airport = loaded?.summary?.airport;
    const rows = choices();
    const count = place === 'ALL' ? airport?.departuresTrackedToday : airport?.departuresTrackedTodayByTerminal?.[place];
    const confirmed = activeDay === day() && flights?.basis === 'COLLECTED_FLIGHT_RECORDS' &&
      airport?.flightScope?.capped === false && count === rows.length && count > 0 &&
      airport.departuresTrackedTodayRetrievedAt === flights.stamp;
    const scheduled = schedule(place);
    $('count-label').textContent = t(confirmed ? 'listed' : 'scheduled');
    withUnit($('scheduled'), confirmed ? number(count) : scheduled ? number(scheduled.flights) : null, 'flights');
  }
  function renderFlights() {
    if (tab === 'work') primaryFlightCount();
    const list = choices();
    const group = new Map();
    for (const row of list) group.set(row.country, (group.get(row.country) || 0) + 1);
    const ranked = [...group.entries()].sort((a,b) => b[1] - a[1]);
    const full = tab === 'countries';
    const count = full ? expandedFlights ? ranked.length : 6 : 5;
    $('destination-title').textContent = t(full ? 'byCountry' : 'major');
    $('expand').textContent = t(full && expandedFlights ? 'fold' : 'seeAll');
    $('expand').hidden = full && ranked.length <= 6;
    $('flight-total').textContent = list.length ? [t('depart'),number(list.length) + t('flights'),t('shareOf')].join(' ') : t(flightRequest ? 'loading' : 'noFlight');
    $('country-rows').replaceChildren(...ranked.slice(0,count).map(([code, amount],index) => {
      const line = node('button'), flag = node('span'), meter = node('span'), bar = node('i');
      line.className = 'country';
      line.setAttribute('aria-haspopup','dialog');
      flag.className = 'flag';
      flag.setAttribute('aria-hidden','true');
      const template = $('flag-' + code);
      flag.append(template ? template.content.cloneNode(true) : document.querySelector('[data-tab="countries"] svg').cloneNode(true));
      meter.className = 'meter';
      bar.style.width = amount * 100 / ranked[0][1] + '%';
      meter.append(bar);
      const percent = 100 * amount / list.length;
      if (full) line.append(node('small',String(index+1)));
      line.append(flag,node('b', region(code)),meter,node('span', number(amount) + t('flights')),node('span', (percent < .5 ? '<1' : Math.round(percent)) + '%'));
      line.addEventListener('click', () => openSearch(code || ''));
      return line;
    }));
    $('flight-day').textContent = formatDay(day()) + ' · ' + t('order');
    const now = formatTime(new Date().toISOString());
    const upcoming = day() === dateOf(0) ? list.filter(row => row.time >= now) : list;
    $('flight-rows').replaceChildren(...flightRows((upcoming.length ? upcoming : list).slice(0,5)));
    if ($('flight-sheet').open) searchFlights();
  }
  for (const button of all('[data-search]')) button.addEventListener('click', () => openSearch());
  $('flightquery').addEventListener('input', () => { countryFilter = null; searchFlights(); });
  $('expand').addEventListener('click', () => {
    if (tab === 'countries') {
      expandedFlights = !expandedFlights;
      renderFlights();
    } else {
      filters.countries = {...selected()};
      document.querySelector('[data-tab="countries"]').click();
    }
  });

  function withUnit(el, value, unit) {
    el.replaceChildren(value ?? t('unknown'));
    if (value != null) el.append(node('em', t(unit)));
  }
  const isLongWait = wait => wait.minutes >= 45;
  function waits(place) {
    const scopes = place === 'ALL' ? ['T1','T2'] : [scopeOf(place)];
    const summary = loaded?.status === 'live' ? loaded.summary : null;
    const airport = summary?.airport;
    const groups = new Map();
    // Keep duplicate measurements together so conflicting observations remain invalid.
    for (const row of Array.isArray(airport?.congestion) ? airport.congestion : []) {
      if (!scopes.includes(row?.terminal) || typeof row.zone !== 'string') continue;
      const key = row.terminal + row.zone.replace(/^DG/, '').replace('_','');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    }
    const observations = Array.from(groups.values()).map(congestion =>
      worker.readCheckpoint({...summary, airport:{...airport, congestion}}, activeDay, congestion[0].terminal)
    ).filter(wait => wait.status === 'current' && wait.minutes != null)
      .sort((a,b) => b.minutes - a.minutes || Number(b.lowerBound) - Number(a.lowerBound) || (a.scope + a.zone).localeCompare(b.scope + b.zone));
    observationExpiry = Math.min(...observations.map(wait => Date.parse(wait.observedAt) + 20 * 60_000));
    // Redrawing a wait card removes expired observations. Retain their
    // deadline for the next foreground refresh without polling the API.
    firstWaitExpiry = Math.min(firstWaitExpiry, observationExpiry);
    function details(scope) {
      const rows = observations.filter(wait => wait.minutes > 0 && (!scope || wait.scope === scope)).map(wait => {
        const row = node('p');
        if (isLongWait(wait)) row.dataset.waitAlert = 'true';
        row.append(node('span', wait.scope + ' · ' + wait.zone), node('small', formatTime(wait.observedAt) + ' ' + t('observed')),
          node('b',number(wait.minutes) + t('minutes') + (wait.lowerBound ? t('atLeast') : '')));
        return row;
      });
      for (const wait of observations) {
        if (wait.minutes === 0 && (!scope || wait.scope === scope)) {
          rows.push(node('small', [wait.scope, wait.zone, formatTime(wait.observedAt), t('zeroWait')].join(' · ')));
        }
      }
      $('gates').replaceChildren(...(rows.length ? rows : [node('p',t('noWait'))]));
    }
    details();
    $('wait-basis').textContent = (observations.length ? t('byPosition') : t('noWait')) + (observations.some(wait => wait.minutes === 0) ? ' · ' + t('zeroWait') : '') + (place === 'CONCOURSE' ? ' · ' + t('t1Scope') : '');
    const terminals = [];
    for (const scope of scopes) {
      const rows = observations.filter(wait => wait.scope === scope);
      if (!rows.length) continue;
      const group = node('div'), heading = node('p'), line = node('ol');
      group.className = 'wait-group';
      const clocks = rows.map(wait => formatTime(wait.observedAt)).sort();
      const period = clocks[0] === clocks.at(-1) ? clocks[0] : clocks[0] + '–' + clocks.at(-1);
      heading.append(node('strong', scope), node('small', period + ' ' + t('observed')));
      const alerts = rows.filter(isLongWait).length;
      if (alerts && settings.lang === 'ko') heading.append(node('b','45분 이상 ' + alerts + '곳'));
      line.setAttribute('aria-label', scope + ' ' + t('checkpoint'));
      line.dataset.scope = scope;
      const longest = rows[0].minutes;
      const varying = rows.some(wait => wait.minutes > 0 && wait.minutes !== longest);
      // Keep the same physical slot for each checkpoint as observations expire.
      const zones = scope === 'T2' ? ['1A','1B','1C','1D','2A','2B','2C','2D']
        : ['1E','1W','2E','2W','3E','3W','4E','4W','5E','5W','6E','6W'];
      for (const zone of zones) {
        const wait = rows.find(item => item.zone === zone);
        const slot = node('li'), card = node(wait && wait.minutes > 0 ? 'button' : 'div'), value = node('b');
        card.className = 'wait-card';
        card.append(node('span',zone),value);
        if (wait?.minutes === 0) {
          // A reported zero does not establish that the lane is operating.
          slot.dataset.zeroWait = 'true';
          withUnit(value, '0', 'minutes');
          card.append(node('small', formatTime(wait.observedAt) + ' · ' + t('zeroWait')));
          card.lastElementChild.className = 'sr';
        } else if (wait) {
          withUnit(value, number(wait.minutes) + (wait.lowerBound ? '+' : ''), 'minutes');
          if (isLongWait(wait)) card.dataset.waitAlert = 'true';
          if (varying && wait.minutes === longest) card.dataset.longest = 'true';
          card.setAttribute('aria-label',[scope,zone,number(wait.minutes) + t('minutes') + (wait.lowerBound ? t('atLeast') : ''),formatTime(wait.observedAt) + ' ' + t('observed')].join(' · '));
          card.setAttribute('aria-haspopup','dialog');
          card.addEventListener('click', () => { details(scope); $('wait-sheet').showModal(); });
        } else {
          value.append(node('span','—'),node('span',t('noWait')));
          value.lastElementChild.className = 'sr';
        }
        slot.append(card);
        line.append(slot);
      }
      group.append(heading,line);
      terminals.push(group);
    }
    $('wait-line').replaceChildren(...terminals);
  }
  let chosenHour, allHours = false;
  let observationExpiry = Infinity, forecastExpiry = Infinity;
  // A single tab stop, arrow-key selection and horizontal scrubbing make all
  // 24 hours usable without requiring a precise tap on a narrow column.
  const plot = $('bars');
  plot.addEventListener('keydown', event => {
    if (event.key === 'Escape') { plot.querySelector('.count-tip')?.remove(); event.target.blur(); return; }
    const current = Number(event.target.dataset.hour);
    const target = {ArrowLeft:current - 1, ArrowRight:current + 1, Home:0, End:23}[event.key];
    if (!Number.isInteger(target)) return;
    event.preventDefault();
    const button = plot.children[Math.max(0, Math.min(23, target))];
    button?.click();
    button?.focus({preventScroll:true});
  });
  let drag;
  plot.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) drag = {id:event.pointerId, start:event.clientX};
  });
  plot.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId || !event.buttons) return;
    if (!plot.hasPointerCapture(event.pointerId)) {
      if (Math.abs(drag.start - event.clientX) < 5) return;
      plot.setPointerCapture(event.pointerId);
    }
    const {left, width} = plot.getBoundingClientRect();
    const index = Math.min(23, Math.max(0, Math.floor((event.clientX - left) / width * 24)));
    const button = plot.children[index];
    if (button?.getAttribute('aria-pressed') === 'false') button.click();
  });
  for (const type of ['pointerup','pointercancel','lostpointercapture']) plot.addEventListener(type, event => {
    if (drag?.id === event.pointerId && event.target === plot) drag = null;
  });
  function graph(forecast, shiftForecast) {
    const {bands, peaks} = forecast;
    $('hours').hidden = !shiftForecast.bands.length;
    $('chart').hidden = !bands.length;
    $('to-hours').hidden = !shiftForecast.bands.length;
    $('bars').replaceChildren();
    $('hours').tBodies[0].replaceChildren();
    $('summary').replaceChildren();
    for (const {hour, people:amount} of shiftForecast.bands) {
      const row = $('hours').tBodies[0].insertRow();
      const header = node('th', band(hour));
      header.scope = 'row';
      row.append(header);
      const cell = row.insertCell();
      if (shiftForecast.peaks.includes(hour)) {
        row.className = 'peak';
        cell.append(node('small', t('peak') + ' '));
      }
      cell.append(people(amount));
    }
    if (!bands.length) return;
    const periods = ['early','morning','afternoon','evening'];
    const high = Math.max(...bands.map(row => row.people));
    const readout = (label, hours, amount) => {
      const line = node('p'), pill = node('span', t(label));
      pill.className = 'pill';
      line.append(pill,node('b',hours),node('b',people(amount)));
      return line;
    };
    const select = hour => {
      const row = bands.find(item => item.hour === hour);
      if (!row) return;
      for (const button of plot.children) {
        const active = +button.dataset.hour === hour;
        button.setAttribute('aria-pressed', String(active));
        button.tabIndex = active ? 0 : -1;
      }
      // The selected column may move. Keep the actual forecast peak visible.
      $('summary').replaceChildren(peaks.length ? readout('dayPeak',peaks.map(band).join(', '),high) : node('p',t('flat')));
      if (!peaks.includes(hour)) $('summary').append(readout('chosen',band(hour),row.people));
    };
    const show = button => {
      const hour = Number(button.dataset.hour);
      const row = bands.find(item => item.hour === hour);
      if (!row) return;
      select(hour);
      plot.querySelector('.count-tip')?.remove();
      const tip = node('span', band(hour) + ' ');
      tip.className = 'count-tip';
      tip.setAttribute('aria-hidden', 'true');
      tip.append(node('b', people(row.people)));
      tip.style.left = 'clamp(86px, ' + ((hour + 0.5) / 24 * 100) + '%, 100% - 86px)';
      button.append(tip);
    };
    plot.onpointerleave = event => {
      if (event.pointerType !== 'mouse') return;
      const focused = plot.querySelector('button:focus');
      if (focused) show(focused);
      else {
        plot.querySelector('.count-tip')?.remove();
        select(chosenHour ?? peaks[0] ?? bands[0].hour);
      }
    };
    for (const {hour, people:amount} of bands) {
      const button = node('button'), bar = node('i');
      button.dataset.hour = hour;
      button.dataset.period = periods[Math.floor(hour / 6)];
      button.setAttribute('aria-label', [t(button.dataset.period),band(hour),people(amount),peaks.includes(hour) && t('peak')].filter(Boolean).join(' · '));
      button.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')show(button);});
      button.addEventListener('blur',()=>button.querySelector('.count-tip')?.remove());
      button.addEventListener('click', () => {
        chosenHour = hour;
        show(button);
        button.focus({preventScroll:true});
      });
      bar.style.height = (high ? 100 * amount / high : 0) + '%';
      if (peaks.includes(hour)) bar.className = 'peak';
      button.append(bar);
      $('bars').append(button);
    }
    select(chosenHour ?? peaks[0] ?? bands[0].hour);
    if (peaks.length) {
      const marker = node('span', people(high));
      marker.className = 'chart-crest';
      marker.setAttribute('aria-hidden','true');
      marker.style.left = 'clamp(40px, ' + ((peaks[0] + 0.5) / 24 * 100) + '%, 100% - 40px)';
      plot.querySelector('[data-hour="' + peaks[0] + '"]')?.append(marker);
    }
    $('axis').replaceChildren(...[0,6,12,18,24].map(hour => node('span',pad(hour))));
  }

  function transferTotal(scope) {
    const data = loaded?.summary?.airport?.transferForecast;
    if (!Array.isArray(data)) return null;
    const scopes = scope === 'ALL' ? ['T1','T2'] : [scope];
    let sum = 0;
    for (const terminal of scopes) {
      const rows = data.filter(row => row?.terminal === terminal);
      const row = rows[0];
      if (rows.length !== 1 || row.serviceDate !== activeDay || !count(row.expectedTransferPassengers) ||
          !(Date.parse(row.retrievedAt) <= Date.now())) return null;
      sum += row.expectedTransferPassengers;
    }
    return count(sum) ? number(sum) : null;
  }

  function renderData() {
    const place = selected().place, scope = scopeOf(place);
    const forecast = worker.readForecast(loaded?.summary, activeDay, place, briefingShift());
    const whole = worker.readForecast(loaded?.summary, activeDay, place, null);
    const scheduled = schedule(place);
    forecastExpiry = Math.min(...[whole, forecast].filter(item => item.bands.length).map(item => Date.parse(item.asOf) + 30 * 3_600_000));
    const {bands, peaks} = forecast;
    const highest = bands.length ? number(Math.max(...bands.map(b => b.people))) : null;
    const headline = !loaded ? t('loading') : loaded.status === 'error' ? t('failed') :
      peaks.length ? peaks.map(band).join(', ') : t(forecast.status);
    const scopeLine = scopeText(place);
    const source = [t('source'), forecast.asOf && stamp(forecast.asOf) + ' KST'].filter(Boolean).join(' · ');
    const saved = loaded?.status === 'saved' ? [t('failed'), stamp(loaded.savedAt), t('saved')].join(' · ') : '';
    const reason = loaded?.failure;
    const explanation = reason && reason !== 'invalid' ? t(reason) : '';
    $('state').dataset.failure = reason || '';
    $('state').textContent = saved ? [saved, explanation].filter(Boolean).join(' · ') :
      loaded?.status === 'error' ? explanation || t('retry') : loaded?.status === 'cleared' ? t('cleared') : '';
    const relative = [-1,0,1].find(offset => dateOf(offset) === activeDay);
    const dateLabel = relative == null ? activeDay : t(['yesterday','today','tomorrow'][relative+1]);
    $('metric').textContent = (scope === 'T1' ? 'T1 ' : '') + t(settings.shift ? 'total' : 'daily');
    const total = whole.bands.length ? number(whole.bands.reduce((sum,row) => sum + row.people,0)) : null;
    withUnit($('daily'), total, 'people');
    $('daily').classList.toggle('unavailable', !total);
    $('source').textContent = !total ? headline : scope === 'T1' ? t('common') : t('official') + ' · ' + dateLabel;
    $('basis').textContent = [activeDay, scopeLine, source, scheduled && (t('flightTotal') + ' · ' + stamp(scheduled.asOf) + ' KST')].filter(Boolean).join(' · ');
    primaryFlightCount();
    withUnit($('transfers'), transferTotal(scope), 'people');
    // The home total and chart cover the day. A configured shift uses the
    // same complete intervals as the briefing, never a fallback daily peak.
    const hour = settings.shift ? forecast.peaks[0] : whole.peaks[0];
    $('peak-label').textContent = t(settings.shift ? 'shiftPeak' : 'dayPeak');
    $('peak-link').dataset.go = settings.shift ? 'guide' : 'airport';
    withUnit($('peak'), hour != null ? pad(hour) + '–' + pad(hour+1) : null, 'hours');
    $('peak').classList.toggle('time', hour != null);
    if (!loaded) $('peak').textContent = t('loading');
    $('table-filter').hidden = !settings.shift;
    $('table-shift').setAttribute('aria-pressed', String(!allHours));
    $('table-all').setAttribute('aria-pressed', String(allHours));
    $('table-caption').textContent = [activeDay,scopeLine,allHours ? t('allDay') : shiftText(),
      !whole.bands.length && headline,source].filter(Boolean).join(' · ');
    $('forecast-basis').textContent = !total ? headline : scope === 'T1' ? t('t1Scope') : t('hourlyBasis');
    graph(whole,allHours ? whole : forecast);
    waits(place);
    const periods = [7,28].map(days => ({
      label:t(days === 7 ? 'previousWeek' : 'previousFour'), value:total ? comparison(scope, days) : null
    }));
    const comparisons = periods.map(({label,value}) => stat(label, change(value)));
    const daily = total ? total + t('people') : t('unknown');
    $('day-summary').replaceChildren(
      stat(t('total'), daily, source),
      stat(t('flightTotal'), scheduled ? number(scheduled.flights) + t('flights') : t('unknown'), scheduled && stamp(scheduled.asOf) + ' KST'),
      ...comparisons
    );
    $('comparisons').replaceChildren(stat(t('total'), daily), ...comparisons.map(el => el.cloneNode(true)));
    $('briefing-title').textContent = [activeDay, scopeLine].join(' · ');
    // An in-flight summary can finish after an invalid time edit. Never
    // replace its warning or offer to share the previous shift.
    if (tab === 'guide' && $('guide-error').textContent) return;
    const peak = node('span',t(briefingShift() ? 'shiftPeak' : 'dayPeak')), amount = node('strong');
    peak.className = 'pill';
    withUnit(amount,highest,'people');
    const sum = bands.reduce((sum,b) => sum+b.people,0);
    $('briefing').replaceChildren(peak,node('b',headline),node('p',t(place) + ' ' + t('hourlyPeople')),amount,
      node('small',bands.length ? shiftText() + ' ' + t('subtotal') + ' ' + people(sum) : source));
    const basic = bands.length ? ['KORETAIL', activeDay + ' · ' + scopeLine, t('metric') + ' · ' + headline, highest + t('people'), source, saved].filter(Boolean).join('\n') : '';
    writer.update(basic ? {
      basic, ko:settings.lang==='ko', key:activeDay+'/'+place, date:activeDay+' · '+scopeLine,
      peak:t(briefingShift() ? 'shiftPeak' : 'dayPeak')+' '+headline+' · '+highest+t('people'),
      daily:t('total')+' '+daily,
      subtotal:shiftText()+' '+t('subtotal')+' '+people(sum),
      compare:periods.map(reportChange).join('\n'),
      basis:[source, saved, '예상 출국객은 실제 이용객 수와 다를 수 있습니다.'].filter(Boolean).join('\n')
    } : null);
  }

  function taskList() {
    const task = {dutyFree:'checkDuty', store:'checkStore', dining:'checkDining', service:'checkService'};
    const tasks = [settings.position === 'gate' ? 'checkGate' : 'checkWait', 'checkFlights', task[settings.sector] || 'checkRate'];
    if (settings.configured && settings.sector !== 'any') tasks.push('checkHandover');
    const key = [activeDay, selected().place, settings.position, settings.sector, briefingShift()?.open, briefingShift()?.close].join('/');
    const marked = new Set(tasks.filter(task => Array.isArray(checks[key]) && checks[key].includes(task)));
    const update = () => { $('progress').textContent = marked.size + ' / ' + tasks.length; };
    $('tasks').replaceChildren(...tasks.map(task => {
      const label = node('label'), checkbox = node('input');
      label.className = 'check';
      checkbox.type = 'checkbox';
      checkbox.name = task;
      checkbox.checked = marked.has(task);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) marked.add(task);
        else marked.delete(task);
        delete checks[key];
        checks[key] = Array.from(marked);
        checks = Object.fromEntries(Object.entries(checks).slice(-14));
        storage.setItem(taskKey, JSON.stringify(checks));
        update();
      });
      label.append(checkbox, node('span', t(task)));
      return label;
    }));
    update();
    $('guide-error').textContent = '';
    $('guide-place').replaceChildren(...places.map(key => option(t(key === 'ALL' ? 'allAirport' : key), key)));
    $('guide-place').value = selected().place;
    $('guide-open').value = briefingShift()?.open || '00:00';
    $('guide-close').value = briefingShift()?.close || '24:00';
    $('setup').hidden = false;
    if (settings.configured) {
      $('shift-label').textContent = [t('setup'), t(settings.place), ...[settings.position, settings.sector].filter(key => key !== 'any').map(t)].join(' · ');
    }
  }

  // loadDay owns the date-checked cache. Keep failure evidence local to
  // this request, never in storage or a later date's response.
  async function readSummary(date, controller) {
    const signal = controller.signal;
    let failure;
    async function fetcher(path, options) {
      const response = await readApi(path, {...options, redirect:'manual'}).catch(error => {
        failure = error.kind || (error instanceof TypeError || error.name === 'TimeoutError' ? 'network' : 'invalid');
        throw error;
      });
      const status = response.status;
      if (response.type === 'opaqueredirect' || status === 511 || (status >= 300 && status < 400) ||
          (status === 200 && /^text\/html\b/i.test(response.headers.get('content-type') || ''))) failure = 'portal';
      else if (status === 429) failure = 'limited';
      else if (status === 408 || status >= 500) failure = 'server';
      else if (!response.ok) failure = 'invalid';
      if (failure) throw Error('Summary unavailable');
      return response;
    }
    async function readOnce() {
      failure = undefined;
      const result = await worker.loadDay(date,{signal,fetcher,storage});
      return result.status === 'live' ? result : {...result, failure:failure || 'invalid'};
    }
    const current = () => controller === request && !signal.aborted && !document.hidden && tab !== 'countries' && day() === date;
    const first = await readOnce();
    if (first.status !== 'error' || !['network','server'].includes(first.failure) || !current()) return first;
    await new Promise(resolve => setTimeout(resolve,1500));
    return current() ? readOnce() : first;
  }

  function refresh(force = false) {
    renderHeader();
    if (exchangeDay && exchangeDay !== dateOf(0)) loadExchange();
    else renderExchange();
    if ((tab === 'work' || tab === 'countries') && loaded?.status !== 'cleared') loadFlights(force);
    if (tab === 'countries') {
      $('state').textContent = '';
      if (force && routeState !== 'loading') routeState = 'idle';
      loadRoutes();
      return;
    }
    const next = day();
    // User navigation or foreground return can outlive the 20-minute wait
    // window. Reload only the summary, with no polling or duplicate request.
    const elapsed = Date.now() - summaryRequestedAt;
    const recheck = loaded && loaded.status !== 'cleared' && !document.hidden &&
      (elapsed >= 20 * 60_000 || (elapsed >= 60_000 &&
        (Date.now() > firstWaitExpiry || loaded.status === 'saved' || loaded.status === 'error')));
    if (next !== activeDay || force || recheck || (!loaded && !request)) {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      summaryRequestedAt = Date.now();
      firstWaitExpiry = Infinity;
      activeDay = next;
      loaded = null;
      chosenHour = null;
      readSummary(next, controller).then(result => {
        if (controller !== request) return;
        loaded = result;
        if (tab !== 'countries') renderData();
      }).catch(() => {
        if (controller !== request) return;
        loaded = {status:'error'};
        if (tab !== 'countries') renderData();
      });
    }
    $('share-state').textContent = '';
    if (tab === 'guide') taskList();
    renderData();
  }

  // Match only named regions, using the same provider aliases as the web home.
  const codes = new Map();
  function regionCode(label) {
    if (!codes.size) {
      const names = ['ko','en'].map(lang => new Intl.DisplayNames([lang], {type:'region', fallback:'none'}));
      for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a,b);
        if (['EU','UN','ZZ','XA','XB','QO'].includes(code) || new Intl.Locale('und-' + code).region !== code) continue;
        for (const name of names) {
          const value = name.of(code);
          if (value) codes.set(value, code);
        }
      }
      for (const [name, code] of [['호주','AU'],['홍콩','HK'],['마카오','MO'],['키르기즈스탄','KG']]) codes.set(name, code);
    }
    return codes.get(label);
  }
  function readMonth(period) {
    const month = period?.month, retrieved = Date.parse(period?.retrievedAt);
    if (period?.operationId !== 'ROUTE_COUNTRY_PASSENGERS' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
        month >= dateOf(0).slice(0,7) || !Array.isArray(period.rows) || !(retrieved <= Date.now())) return null;
    const [year, m] = month.split('-').map(Number);
    if (retrieved < Date.UTC(year, m, 1) - 9 * 3_600_000) return null;
    const byCode = new Map();
    for (const row of period.rows) {
      if (row?.aggregate !== false || typeof row.label !== 'string') continue;
      const label = row.label.trim(), code = regionCode(label);
      if (!code) continue;
      byCode.set(code, !byCode.has(code) && count(row.departures) ? {code, label, departures:row.departures} : null);
    }
    const rows = Array.from(byCode.values()).filter(Boolean).sort((a,b) => b.departures - a.departures || a.label.localeCompare(b.label, 'ko'));
    return rows.length ? {month, rows, byCode, retrieved, prior:isoDay(Date.UTC(year,m - 2,1)).slice(0,7)} : null;
  }
  async function loadRoutes() {
    if (routeState !== 'idle') return renderRoutes();
    routeState = 'loading';
    renderRoutes();
    try {
      const response = await readApi('/api/live/airport-passenger-stats');
      if (!response.ok) throw Error();
      const result = await response.json();
      const current = readMonth(result.current?.ROUTE_COUNTRY_PASSENGERS);
      if (result.status !== 'READY' || !current) throw Error();
      const previous = readMonth(result.previous?.ROUTE_COUNTRY_PASSENGERS);
      routeMonths = {current, previous:previous?.month === current.prior ? previous : null};
      routeState = 'ready';
    } catch { routeState = 'error'; }
    renderRoutes();
  }
  function renderRoutes() {
    const ready = routeState === 'ready';
    $('search').disabled = !ready;
    $('route-five').replaceChildren();
    $('routes-all').hidden = $('no-result').hidden = true;
    $('route-basis').textContent = t('routeBasis');
    if (!ready) {
      $('route-date').textContent = routeState === 'error' ? t('retry') : t('loading');
      return;
    }
    const {current, previous} = routeMonths;
    const {rows, month, retrieved} = current;
    $('route-date').textContent = month + ' · ' + stamp(retrieved) + ' KST';
    const names = new Intl.DisplayNames([settings.lang], {type:'region'});
    const query = $('search').value.trim().toLowerCase();
    const results = rows.map((row,index) => ({...row, index, name:names.of(row.code)})).filter(row =>
      [row.code, row.name, row.label].some(text => text.toLowerCase().includes(query)));
    $('no-result').hidden = results.length !== 0;
    $('routes-all').hidden = rows.length <= 6 || Boolean(query);
    $('routes-all').textContent = expanded ? t('top') : t('full') + ' (' + rows.length + ')';
    $('route-five').replaceChildren(...results.slice(0, expanded || query ? rows.length : 6).map(row => {
      const item = node('li'), details = node('details'), title = node('summary');
      const meter = node('i');
      meter.style.width = (rows[0].departures ? 100 * row.departures / rows[0].departures : 0) + '%';
      title.append(node('span', number(row.index + 1)), node('strong', row.name), node('b', people(row.departures)), meter);
      const prior = previous?.byCode.get(row.code)?.departures;
      const values = node('dl');
      values.append(stat(month, people(row.departures)), stat(current.prior, count(prior) ? people(prior) : t('unknown')),
        stat(t('previousMonth'), change(prior > 0 ? (row.departures / prior - 1) * 100 : null)));
      details.append(title, values);
      item.append(details);
      return item;
    }));
  }

  // Mirror lib/duty-free-exchange.ts. A prior confirmed rate belongs only to
  // its application date. The airport date selector never reprices a rate.
  function verifiedRate(item) {
    if (item?.vendor !== 'shilla' || item.scope !== 'INTERNET_SHOP' || item.currency !== 'USD' ||
        item.verified !== true || item.sourceUrl !== 'https://www.shilladfs.com/estore/kr/ko/' ||
        !Number.isFinite(item.krwPerUnit) || item.krwPerUnit <= 0 ||
        ![dateOf(-1),dateOf(0)].includes(item.serviceDateKst)) return false;
    const instant = Date.parse(item.verifiedAt);
    if (!Number.isFinite(instant) || instant > Date.now()) return false;
    const checkedDay = isoDay(instant + 9 * 3_600_000);
    return item.serviceDateKst === checkedDay ||
      (item.dateEvidence === 'EXPLICIT_SOURCE_DATE' && item.serviceDateKst <= isoDay(Date.parse(checkedDay) + dayMs));
  }
  function renderExchange() {
    if (externalRate) {
      $('fx-label').textContent = t('currency');
      $('fx-short').textContent = t('rateLink');
      $('fx-head').dataset.state = 'external';
      $('fx-head').setAttribute('aria-label', t('currency') + ' · ' + t('rateLink'));
      $('fx').querySelector('.rate-card').hidden = true;
      $('fx-detail').textContent = t('rateExternal');
      return;
    }
    if (exchange && !verifiedRate(exchange)) exchange = null;
    const date = exchange?.serviceDateKst;
    const historic = date && date !== dateOf(0);
    const dated = historic || (date && day() !== date);
    const state = exchange ? (historic ? 'previous' : 'today') : exchangeLoading ? 'loading' : 'missing';
    const label = dated ? t('currency') + ' ' + formatDay(date) : t('currency');
    const amount = exchange ? '1 USD = ' + exchange.krwPerUnit.toLocaleString(settings.lang, {
      minimumFractionDigits:2,maximumFractionDigits:4
    }) + t('won') : t(exchangeLoading ? 'loading' : 'unknown');
    $('fx-label').textContent = label;
    $('fx-short').textContent = amount;
    $('fx-head').dataset.state = state;
    $('fx-head').setAttribute('aria-label', [label, amount, historic && t('noRate')].filter(Boolean).join(' · '));
    $('fx-when').textContent = exchange ? t('rateDate') + '  ' + date : '';
    $('fx-time').textContent = exchange ? [t('checked'), stamp(exchange.verifiedAt), 'KST'].join(' ') : '';
    $('fx-value').textContent = amount;
    $('fx-detail').textContent = [
      !exchangeLoading && (!exchange || historic) && t('noRate'),
      exchangeFailed && t('failed'),
      t('rateWarning')
    ].filter(Boolean).join('\n');
  }
  async function loadExchange() {
    if (externalRate || exchangeLoading) return;
    const seq = ++exchangeRequest;
    exchangeDay = dateOf(0);
    exchangeLoading = true;
    exchangeFailed = false;
    renderExchange();
    try {
      const response = await readApi('/api/live/duty-free-exchange');
      if (!response.ok) throw Error();
      const snapshot = await response.json();
      if (seq !== exchangeRequest) return;
      const group = snapshot.sources?.find(item => item.vendor === 'shilla');
      if (!group || group.errorCode === 'STORAGE_UNAVAILABLE') throw Error();
      exchange = [group.observation, ...(group.observations || [])].filter(verifiedRate)
        .sort((a,b) => b.serviceDateKst.localeCompare(a.serviceDateKst) || Date.parse(b.verifiedAt) - Date.parse(a.verifiedAt))[0] || null;
    } catch {
      if (seq === exchangeRequest) exchangeFailed = true;
    } finally {
      if (seq === exchangeRequest) {
        exchangeLoading = false;
        renderExchange();
      }
    }
  }
  function syncHours() {
    $('open').disabled = $('close').disabled = $('all-day').checked;
    $('errors').textContent = '';
  }
  function openSettings() {
    $('shift-place').value = settings.place;
    $('position').value = settings.position;
    $('sector').value = settings.sector;
    $('all-day').checked = !settings.shift;
    $('open').value = settings.shift?.open || '07:00';
    $('close').value = settings.shift?.close || '15:00';
    syncHours();
  }
  for (let half = 0; half <= 48; half++) {
    const time = clock(half / 2);
    if (half < 48) $('open').append(option(time, time));
    if (half > 0) $('close').append(option(time, time));
  }
  $('guide-open').replaceChildren(...Array.from($('open').options, item => item.cloneNode(true)));
  $('guide-close').replaceChildren(...Array.from($('close').options, item => item.cloneNode(true)));
  $('fields').addEventListener('change', () => {
    const shift = {open:$('guide-open').value, close:$('guide-close').value};
    $('guide-error').textContent = validShift(shift) ? '' : t('short');
    if (!validShift(shift)) {
      $('briefing').textContent = t('short');
      writer.update(null);
      $('share-state').textContent = '';
      $('share').disabled = true;
      return;
    }
    const place = $('guide-place').value;
    settings = {...settings, configured:true, place, shift:shift.open === '00:00' && shift.close === '24:00' ? null : shift};
    storage.setItem(prefKey, JSON.stringify(settings));
    for (const filter of Object.values(filters)) filter.place = place;
    refresh();
  });
  $('to-hours').addEventListener('click', () => $('hours-sheet').showModal());
  $('table-all').addEventListener('click', () => { allHours = true; renderData(); });
  $('table-shift').addEventListener('click', () => { allHours = false; renderData(); });
  $('hours-sheet').addEventListener('close', () => { allHours = false; renderData(); });
  $('all-day').addEventListener('change', syncHours);
  $('settings').addEventListener('submit', event => {
    event.preventDefault();
    const shift = $('all-day').checked ? null : {open:$('open').value, close:$('close').value};
    if (shift && !validShift(shift)) {
      $('errors').textContent = t('short');
      $('close').focus();
      return;
    }
    settings = {...settings, place:$('shift-place').value, position:$('position').value, sector:$('sector').value, shift, configured:true};
    storage.setItem(prefKey, JSON.stringify(settings));
    for (const filter of Object.values(filters)) filter.place = settings.place;
    $('prefs').close();
    refresh();
  });
  $('confirm').addEventListener('click', () => {
    try {
      writer.reset();
      for (const key of [prefKey,taskKey,'koretail-business-v1',...[0,1,2].map(slot => 'koretail-worker-forecast-v1-' + slot)]) localStorage.removeItem(key);
    } catch {
      $('reset').close();
      $('prefs').close();
      storageError('resetFailed');
      return;
    }
    // Drop all in-memory copies as well. A reset must not immediately recreate
    // a forecast cache or retain the last shift behind the confirmation sheet.
    request?.abort();
    request = null;
    flightRequest?.controller.abort();
    flightRequest = null;
    flights = null;
    ++exchangeRequest;
    exchange = null;
    exchangeDay = null;
    exchangeLoading = false;
    exchangeFailed = false;
    checks = {};
    routeState = 'idle';
    routeMonths = null;
    expanded = false;
    $('search').value = '';
    $('warning').hidden = true;
    $('reset').close();
    $('prefs').close();
    settings = readSettings();
    for (const key of Object.keys(tabs)) filters[key] = {place:settings.place, offset:0};
    tab = 'work';
    activeDay = dateOf(0);
    loaded = {status:'cleared'};
    localize();
    renderRoutes();
    taskList();
    openSettings();
    refresh();
    document.querySelector('.shell').scrollTop = 0;
    window.scrollTo(0,0);
  });
  for (const dialog of all('dialog')) {
    const close = node('button');
    close.className = 'dismiss';
    close.dataset.name = 'done';
    close.textContent = '×';
    close.addEventListener('click', () => dialog.close());
    dialog.prepend(close);
    dialog.addEventListener('click', event => {
      if (event.target === dialog && event.clientY < dialog.getBoundingClientRect().top) dialog.close();
    });
  }
  for (const button of all('[data-dialog]')) button.addEventListener('click', () => {
    const id = button.dataset.dialog;
    if (id === 'prefs') openSettings();
    if (id === 'calendar') {
      $('day-input').value = day();
      $('day-input').max = dateOf(1);
    }
    if (id === 'hours-sheet') { allHours = true; renderData(); }
    if (id === 'fx' && !exchange) loadExchange();
    if (id === 'wait-sheet') waits(selected().place);
    $(id).showModal();
  });
  for (const button of all('[data-lang]')) button.addEventListener('click', () => {
    settings.lang = button.dataset.lang;
    storage.setItem(prefKey, JSON.stringify(settings));
    $('languages').close();
    localize();
    refresh();
  });
  for (const button of all('[data-offset]')) button.addEventListener('click', () => {
    selected().offset = Number(button.dataset.offset);
    delete selected().date;
    $('calendar').close();
    refresh();
  });
  for (const button of all('button[data-place]')) button.addEventListener('click', () => {
    selected().place = button.dataset.place;
    chosenHour = null;
    expandedFlights = false;
    refresh();
  });
  $('day-form').addEventListener('submit', event => {
    event.preventDefault();
    selected().date = $('day-input').value;
    $('calendar').close();
    refresh();
  });
  $('routes-all').addEventListener('click', () => { expanded = !expanded; renderRoutes(); });
  $('search').addEventListener('input', renderRoutes);
  $('share').addEventListener('click', async () => {
    if (!shareText) return;
    const text = shareText;
    $('share').disabled = true;
    $('share-state').textContent = '';
    try {
      const result = await window.webkit.messageHandlers.shareBriefing.postMessage(text);
      if (!result && shareText === text) $('share-state').textContent = t('cancelled');
    } catch {
      if (shareText === text) $('share-state').textContent = t('shareError');
    } finally { $('share').disabled = !shareText; }
  });
  $('refresh').addEventListener('click', () => { refresh(true); loadExchange(); });
  for (const link of all('[data-tab], [data-go]')) link.addEventListener('click', event => {
    event.preventDefault();
    const next = link.dataset.tab || link.dataset.go;
    // Explicit shortcuts carry the current scope. Bottom tabs retain their
    // own temporary filters, and navigating never writes shift preferences.
    if (link.dataset.go === 'airport' || link.dataset.go === 'guide') filters[next] = {...selected()};
    expandedFlights = false;
    tab = next;
    refresh();
    $('title').focus({preventScroll:true});
    document.querySelector('.shell').scrollTop = 0;
    window.scrollTo(0, 0);
  });
  window.addEventListener('online', () => {
    if (document.hidden || loaded?.status === 'cleared' || (request && !loaded)) return;
    // A valid old response does not prove the newly connected network works.
    refresh(true);
    loadExchange();
  });
  // iOS may deliver both events, or only pageshow on a restored page.
  // Retire a suspended read so a frozen promise cannot leave a blank screen.
  function resume() {
    if (document.hidden) {
      if (request && !loaded) {
        request.abort();
        request = null;
      }
      return;
    }
    if (!$('fx').open) renderExchange();
    refresh();
  }
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
  // Expire old checkpoint observations and advance relative dates without
  // polling an API in the background.
  setInterval(() => {
    if (document.hidden) return;
    if (exchangeDay && exchangeDay !== dateOf(0)) loadExchange();
    else if (exchange && !verifiedRate(exchange)) renderExchange();
    if (tab === 'countries') {
      if (flights && flights.date !== day()) loadFlights(true);
      return;
    }
    if (activeDay !== day()) refresh();
    else if (Date.now() > forecastExpiry) renderData();
    else if (Date.now() > observationExpiry) waits(selected().place);
  }, 60_000);
  function scaleLayout() {
    root.toggleAttribute('data-large', parseFloat(getComputedStyle(root).fontSize) > 18);
  }
  new MutationObserver(scaleLayout).observe(root, {attributes:true,attributeFilter:['style']});
  scaleLayout();
  const nav = document.querySelector('nav');
  const header = document.querySelector('header');
  const layout = new ResizeObserver(() => {
    root.style.setProperty('--nav-height', nav.offsetHeight + 'px');
    root.style.setProperty('--header-height', header.offsetHeight + 'px');
  });
  layout.observe(nav);
  layout.observe(header);
  localize();
  refresh();
  loadExchange();
})();
