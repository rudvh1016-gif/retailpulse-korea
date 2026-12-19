// Cached introductions may still have plain home links.
document.querySelectorAll('a[href="/ko"]').forEach((link) => {
  link.href = "/ko?entry=glance";
});
// An installed staff app has its own entry point and cannot install this web page.
if (navigator.userAgent.includes("KORETAILStaff/") || new URLSearchParams(location.search).get("source") === "staff-app") {
  document.querySelector(".guide-install")?.remove();
  if (!navigator.userAgent.includes("KORETAILStaff/")) {
    document.addEventListener("click", (event) => {
      const link = event.target.closest?.('a[href^="/ko"]');
      if (!link) return;
      const url = new URL(link.href);
      url.searchParams.set("source", "staff-app");
      link.href = url.href;
    }, true);
  }
}
try {
  sessionStorage.setItem("koretail:service-guide:session", "1");
} catch {}
// A service link (including a briefing, guide or installation link) is an
// explicit choice to enter. Scrolling or closing the tour does not count.
document.addEventListener("click", (event) => {
  const link = event.target.closest("a[href]");
  if (!link || link.origin !== location.origin || !/^\/ko(?:\/|$)/.test(link.pathname)) return;
  for (const store of ["localStorage", "sessionStorage"]) {
    try {
      window[store].setItem("koretail:service-guide:entered", "1");
      if (window[store].getItem("koretail:service-guide:entered") === "1") break;
    } catch {}
  }
});
const phoneViewport = matchMedia("(max-width:780px) and (min-height:540px)");
const motionKey = "koretail:service-guide:motion";
let handheld = false, vivid = false, preferVivid = true;
try {
  preferVivid = localStorage.getItem(motionKey) !== "standard";
} catch {}

const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)],
  clamp = (x) => Math.max(0, Math.min(1, x)),
  interval = (p, a, b) => clamp((p - a) / (b - a)),
  ease = (t) => t * t * (3 - 2 * t),
  times = [
    [
      617, 216, 162, 395, 2154, 5811, 7921, 9163, 8421, 6900, 6388, 5785, 5142, 5043, 4514, 4016, 4460, 5125,
      4887, 3607, 2133, 1716, 1244, 627,
    ],
    [
      617, 216, 151, 262, 1323, 2931, 3337, 4629, 5223, 4573, 4194, 3648, 3145, 2937, 2456, 2446, 2609, 2762,
      2935, 2451, 1673, 1225, 1165, 627,
    ],
    [
      0, 0, 11, 133, 831, 2880, 4584, 4534, 3198, 2327, 2194, 2137, 1997, 2106, 2058, 1570, 1851, 2363, 1952,
      1156, 460, 491, 79, 0,
    ],
  ],
  fmt = (x) => x.toLocaleString("ko-KR"),
  time = (x) => String(x).padStart(2, "0") + ":00";
const reduced = matchMedia("(prefers-reduced-motion: reduce)"),
  narrow = matchMedia("(max-width:780px), (max-height:599px)"),
  row = $(".row"),
  steps = all(".step"),
  screens = all(".screen"),
  sw = all(".switch button"),
  move = all(".tools button"),
  story = $(".story"),
  gallery = $(".gallery"),
  sticker = $(".sticker"),
  float = $(".float"),
  head = $("header");
function bars(el, n) {
  const r = times[n],
    m = Math.max(...r);
  if (!el.children.length) el.innerHTML = "<i></i>".repeat(24);
  [...el.children].forEach((e, i) => {
    e.style.setProperty("--order", i);
    e.style.height = r[i] / 100 + "%";
    e.className = r[i] === m ? "peak" : "";
    e.title = time(i) + " · " + fmt(r[i]) + "명";
  });
  if (el.classList.contains("large"))
    el.setAttribute("aria-label", r.map((v, i) => i + "시 " + fmt(v) + "명").join(", "));
}
all(".bars").forEach((e) => bars(e, 0));
// Read the selected hour against the same 24 samples as the terminal board.
const pick = $("#hour-pick"),
  places = all(".place-tabs button"),
  columns = all(".hour-chart i");
let terminal = 0;
function showHour(index) {
  const values = times[terminal],
    peak = values.indexOf(Math.max(...values));
  const count = values[index],
    diff = index ? count - values[index - 1] : 0;
  const previous = String(index - 1).padStart(2, "0") + "시";
  const change =
    diff === 0
      ? previous + "와 같아요"
      : previous + "보다 " + fmt(Math.abs(diff)) + "명 " + (diff > 0 ? "많아요" : "적어요");
  const note = index === 0 ? "자정부터 한 시간 동안의 예보" : change;
  const span = time(index) + " – " + time(index + 1);
  pick.value = String(index);
  pick.setAttribute("aria-valuetext", span + ", " + fmt(count) + "명, " + note);
  $("#when").textContent = span;
  $("#people").textContent = fmt(count) + "명";
  $("#hour-diff").textContent = note;
  $("#busiest").textContent = index === peak ? "가장 붐비는 시간" : "가장 붐비는 " + peak + "시로 이동";
  $("#busiest").disabled = index === peak;
  $("#earlier").disabled = index === 0;
  $("#later").disabled = index === 23;
  columns.forEach((bar, i) => bar.classList.toggle("chosen", i === index));
}
function showPlace(index) {
  terminal = index;
  places.forEach((el, i) => el.setAttribute("aria-pressed", String(i === index)));
  bars($(".hour-chart .bars"), index);
  showHour(times[index].indexOf(Math.max(...times[index])));
}
places.forEach((el, i) => el.addEventListener("click", () => showPlace(i)));
pick.addEventListener("input", () => showHour(pick.valueAsNumber));
$("#earlier").onclick = () => showHour(Math.max(0, pick.valueAsNumber - 1));
$("#later").onclick = () => showHour(Math.min(23, pick.valueAsNumber + 1));
$("#busiest").onclick = () => showPlace(terminal);
showPlace(0);

function select(n) {
  sw.forEach((b, i) => b.setAttribute("aria-pressed", i === n));
  let r = times[n],
    m = Math.max(...r),
    i = r.indexOf(m);
  $("#area").textContent = ["공항 전체", "T1 (탑승동 포함)", "T2"][n] + " · 예상 피크";
  $("#hour").textContent = time(i) + " – " + time(i + 1);
  $("#count").textContent = fmt(m) + "명";
  bars($(".large"), n);
}
sw.forEach((b, i) => (b.onclick = () => select(i)));
let simple = true,
  active = -1,
  last = -1;
function setStep(n) {
  if (n === active) return;
  active = n;
  steps.forEach((s, i) => {
    s.classList.toggle("active", i === n);
    s.setAttribute("aria-pressed", i === n);
    screens[i].classList.toggle("on", n === i);
  });
}
const dist = (e) => e.offsetHeight - e.firstElementChild.offsetHeight,
  progress = (e) => clamp((head.offsetHeight - e.getBoundingClientRect().top) / Math.max(1, dist(e))),
  jump = (e, t) =>
    window.scrollTo({ top: e.offsetTop - head.offsetHeight + t * dist(e), behavior: "instant" });
steps.forEach(
  (s, i) =>
    (s.onclick = () =>
      handheld
        ? jump(story, [0.04, 0.4, 0.76][i])
        : simple
          ? setStep(i)
          : jump(story, [0.04, 0.235, 0.445][i])),
);
function arrowState() {
  move[0].disabled = row.scrollLeft < 3;
  move[1].disabled = row.scrollWidth - row.clientWidth - row.scrollLeft < 3;
}
function slide(x) {
  let limit = row.scrollWidth - row.clientWidth;
  if (!limit) return;
  let v = clamp(x / limit);
  if (simple) row.scrollTo({ left: limit * v, behavior: reduced.matches ? "instant" : "smooth" });
  else jump(gallery, 0.065 + 0.87 * v);
}
move.forEach(
  (b, i) =>
    (b.onclick = () =>
      slide(row.scrollLeft + (i ? 1 : -1) * (row.children[1].offsetLeft - row.children[0].offsetLeft))),
);
row.addEventListener("scroll", arrowState, { passive: true });
all(".card").forEach(
  (c, i) =>
    (c.onfocus = () => {
      if (c.matches(":focus-visible") && !simple) slide(((row.scrollWidth - row.clientWidth) * i) / 4);
    }),
);
function paint(el, t = "", o = 1) {
  el.style.transform = t;
  el.style.opacity = o;
}
// This walkthrough never reads or writes the reader's shift preferences.
const tour = $("#briefing"),
  briefPanel = $(".brief-split"),
  briefCard = $(".shift-card");
const scenes = all(".shift-scene, #office"),
  choices = all(".brief-choices button"),
  words = all(".brief-words > div");
const schedule = $("#shift-span"),
  workplace = $("#shift-place");
// Confirmed departures only. T1 includes the concourse. The two shifts begin at 06 and 12.
const flightSamples = [
  [166, ["일본", 58], ["중국", 50], ["베트남", 12]],
  [147, ["중국", 48], ["일본", 37], ["베트남", 14]],
  [140, ["일본", 57], ["중국", 33], ["미국", 9]],
  [122, ["일본", 42], ["중국", 16], ["베트남", 11]],
];
function updateShift() {
  const zone = Number(workplace.value),
    start = Number(schedule.value);
  const hourly = times[zone].slice(start, start + 9);
  const max = Math.max(...hourly),
    min = Math.min(...hourly);
  for (const [name, value] of [
    ["high", max],
    ["low", min],
  ]) {
    const hour = start + hourly.indexOf(value);
    $("#" + name + "-time").textContent = time(hour) + " – " + time(hour + 1);
    $("#" + name + "-num").textContent = fmt(value) + "명";
  }
  const graph = $("#shift-graph");
  if (!graph.childElementCount) graph.innerHTML = "<i></i>".repeat(hourly.length);
  [...graph.children].forEach((bar, i) => {
    bar.style.setProperty("--order", i);
    bar.style.setProperty("--v", (hourly[i] / max) * 100 + "%");
    bar.dataset.hr = String(i + start).padStart(2, "0");
    bar.dataset.mark = hourly[i] === max ? "high" : hourly[i] === min ? "low" : "";
  });
  const [total, ...routes] = flightSamples[(zone - 1) * 2 + Number(start === 12)];
  $("#flight-place").textContent =
    (zone === 1 ? "T1 · 탑승동 포함" : "T2") + "　" + time(start) + " – " + time(start + 9);
  $("#shift-flights").textContent = total + "편";
  $(".country-list").innerHTML = routes
    .map(
      ([country, count]) =>
        "<div><span>" +
        country +
        '</span><i style="--v:' +
        (count / routes[0][1]) * 100 +
        '%"></i><b>' +
        count +
        "편</b></div>",
    )
    .join("");
}
workplace.onchange = schedule.onchange = updateShift;
updateShift();
const preparation = [
  {
    checks: [
      [
        "이 색상으로 새 제품 있나요?",
        "테스터 밑면과 새 제품 상자의 색상 번호를 맞춰 보고, 품절이면 비슷한 색을 하나 골라 두세요",
      ],
      [
        "쿠폰을 써도 사은품을 받을 수 있나요?",
        "사은품을 드리는 기준이 쿠폰 적용 전 금액인지 할인 후 금액인지 살펴보고, 남은 수량도 세어 두세요",
      ],
    ],
    phrase: "쿠폰을 써도 사은품을 받으실 수 있는지 확인할게요",
  },
  {
    checks: [
      [
        "같은 사이즈로 새 옷이 있나요?",
        "옷 안쪽 라벨의 품번으로 재고를 찾고, 같은 색상과 사이즈 중 예약된 옷은 따로 빼 두세요",
      ],
      [
        "이 색상도 할인되나요?",
        "행사에 포함된 색상인지 살펴보고 손님이 고른 옷의 바코드를 찍어 최종 가격을 확인하세요",
      ],
    ],
    phrase: "같은 색상으로 새 상품이 있는지 볼게요",
  },
  {
    checks: [
      [
        "이 위스키는 한 병에 몇 mL인가요?",
        "같은 위스키도 700mL와 1L가 있으니 병과 상자, 가격표에 적힌 용량을 맞춰 보세요",
      ],
      [
        "두 병을 사면 얼마인가요?",
        "서로 다른 제품도 묶음 할인이 되는지 확인한 뒤 한 병 가격과 두 병의 총액을 알려 주세요",
      ],
    ],
    phrase: "고르신 두 병에 할인이 적용되는지 확인해 드릴게요",
  },
  {
    checks: [
      [
        "이 가격은 한 갑 기준인가요?",
        "가격표가 한 갑 기준인지 한 보루 기준인지 살펴보고, 한 보루에 몇 갑이 들었는지 확인하세요",
      ],
      [
        "도착지에 몇 갑까지 가져갈 수 있나요?",
        "어느 나라로 가시는지 여쭤본 뒤 도착지 세관 안내에서 담배 종류별 수량과 단위를 확인하세요",
      ],
    ],
    phrase: "도착하시는 나라의 세관 안내를 같이 확인해 볼게요",
  },
  {
    checks: [
      [
        "지금 주문하면 얼마나 걸리나요?",
        "주문이 몇 잔 밀려 있는지 보고 바리스타에게 지금 주문하면 언제 나오는지 물어보세요",
      ],
      [
        "포장한 음료는 어디서 받나요?",
        "포장 음료를 놓을 곳을 정하고 결제할 때 수령 위치와 주문 번호를 함께 알려 주세요",
      ],
    ],
    phrase: "음료가 언제 나올지 먼저 알아봐 드릴게요",
  },
];
const industries = all(".industry-list button");
function setIndustry(i) {
  industries.forEach((b, n) => b.setAttribute("aria-pressed", String(i === n)));
  const { checks, phrase } = preparation[i];
  $("#store-phrase").textContent = "“" + phrase + "”";
  $(".check-lines").innerHTML = checks
    .map(
      ([title, body]) =>
        '<div><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" opacity=".11"/><path d="m7 12 3 3 7-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><strong>' +
        title +
        "</strong><span>" +
        body +
        "</span></div>",
    )
    .join("");
}
industries.forEach((button, i) => (button.onclick = () => setIndustry(i)));
setIndustry(0);
// A dated T2 report from a later collection, independent of the shift selector and any saved draft.
const office = $("#office");
if (office) {
  const destinations = [["일본행", 83], ["중국 본토행", 40], ["미국행", 20], ["베트남행", 15], ["대만행", 11], ["태국행", 9]];
  const comparisons = [
    ["지난주 같은 요일", 245, 21, 9, "2026-12-09"],
    ["전월 일평균", 242.4, 18.4, 8, "2026-11-01–2026-11-30 · 포함일 30/30일"],
  ];
  const notes = [
    ["현장 상황", "오전에 선물 포장 요청이 많았습니다"],
    ["완료한 조치", "옆 매장에서 쇼핑백 50장을 빌렸습니다"],
    ["본사 요청 사항", "중형 쇼핑백 추가 입고일을 알려 주세요"],
  ];
  const list = $("#office-destinations ul"), comparePart = $("#office-comparison"), memo = $("#office-notes");
  list.innerHTML = destinations.map(([place, count]) =>
    `<li>${place}<i style="width:${count / destinations[0][1] * 100}%" aria-hidden="true"></i><b>${count}편</b></li>`
  ).join("");
  for (const [label, base, delta, rate] of comparisons) {
    comparePart.insertAdjacentHTML("beforeend",
      `<div class="line"><span>${label} <small>${base}편</small></span>
        <b class="change-rate" data-direction="down" aria-label="${delta}편 감소, ${rate}% 감소">△ ${delta}편 (△ ${rate}%)</b></div>`);
  }
  for (const [label, text] of notes) {
    memo.insertAdjacentHTML("beforeend", `<p><b>${label}</b> ${text}</p>`);
  }
  for (const input of all(".office-options input")) {
    const part = $("#office-" + input.name);
    const update = () => { part.hidden = !input.checked; };
    input.addEventListener("change", update);
    update();
  }

  const dialog = $("#office dialog"), message = dialog.querySelector("pre"), status = dialog.querySelector('[role="status"]');
  $(".office-open").onclick = () => {
    const lines = ["[공항 매장 근무 보고]", "2026-12-16 · T2", "- 선택 근무 · T2 전체 출발 예정 224편", "- 출발편 최다 시간 09:00–10:00 · 28편"];
    if (!$("#office-destinations").hidden) {
      lines.push("", "■ 주요 출발 목적지", ...destinations.map(([place, count]) => `- ${place} ${count}편`), "국가·지역 기준 · 승객 국적과 다름");
    }
    if (!comparePart.hidden) {
      lines.push("", "■ 같은 근무시간으로 비교");
      comparisons.forEach(([label, base, delta, rate, period], i) => {
        lines.push(`- ${i ? "②" : "①"} ${label}: △ ${delta}편 (△ ${rate}%) · 비교 기준 ${base}편 · ${period}`);
      });
    }
    lines.push("", "인천국제공항공사 운항자료 수집", "2026년 12월 16일 18:28 KST", "항공편 수는 승객 수나 매장 방문·매출 예측이 아닙니다");
    if (!memo.hidden) for (const [label, text] of notes) lines.push("", "■ " + label, text);
    message.replaceChildren();
    lines.forEach((line, i) => {
      if (i) message.append("\n");
      if (line.endsWith(" KST")) {
        const stamp = document.createElement("span");
        stamp.className = "office-stamp";
        stamp.textContent = line;
        message.append(stamp);
      } else message.append(line);
    });
    status.textContent = "";
    dialog.showModal();
    message.scrollTop = 0;
  };
  $(".office-close").onclick = () => dialog.close();
  $(".office-copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText("[코리테일 예시]\n" + message.textContent);
      status.textContent = "예시 문구를 복사했어요";
    } catch {
      status.textContent = "위 문구를 직접 선택해 복사하세요";
    }
  };
}


const briefLink = $(".brief-bottom .go");
const shiftLink = briefLink.getAttribute("href");
const shiftLabel = briefLink.firstChild.textContent;
let briefStep = -1,
  scrollBrief = false;
function displayBrief(index) {
  if (index === briefStep) return;
  briefPanel.style.setProperty("--from", index > briefStep ? "21px" : "-21px");
  briefPanel.style.setProperty("--direction", index > briefStep ? 1 : -1);
  briefStep = index;
  choices.forEach((button, i) => {
    button.setAttribute("aria-pressed", String(index === i));
    scenes[i].hidden = words[i].hidden = index !== i;
  });
  briefCard.hidden = !office.hidden;
  if (briefLink.dataset.reportHref) {
    briefLink.href = office.hidden ? shiftLink : briefLink.dataset.reportHref;
    briefLink.firstChild.textContent = office.hidden ? shiftLabel : "웹에서 브리핑 열기 ";
  }
  $(".brief-next").firstChild.textContent = ["출발편 보기 ", "매장 준비 ", "다음 ", "처음부터 "][index];
}
function pickBrief(index) {
  if (scrollBrief) jump(tour, (index + 0.5) / choices.length);
  else if (tour.getBoundingClientRect().top < head.offsetHeight - 5)
    tour.scrollIntoView({ behavior: reduced.matches ? "instant" : "smooth" });
  displayBrief(index);
}
choices.forEach((button, i) => (button.onclick = () => pickBrief(i)));
$("#edit-shift").onclick = () => {
  pickBrief(0);
  schedule.focus({ preventScroll: true });
};
$(".brief-next").onclick = () => pickBrief((briefStep + 1) % choices.length);

// Existing report links now land on the last tab inside the tour.
function followReportLink() {
  if (location.hash === "#briefing" && !scrollBrief) displayBrief(0);
  if (location.hash !== "#office") return;
  pickBrief(choices.length - 1);
  if (!scrollBrief) tour.scrollIntoView({ behavior: "instant" });
}
addEventListener("hashchange", followReportLink);
addEventListener("pageshow", (event) => {
  if (!event.persisted) document.fonts.ready.then(followReportLink);
});
function setupBrief() {
  scrollBrief = handheld || !simple;
  tour.classList.toggle("scrolling", scrollBrief);
  // Use the ordinary document flow when a short viewport or large type needs more room.
  // Reserve two wrapped lines for the longer store answers on very narrow phones.
  const margin = handheld ? (innerWidth < 355 ? 60 : 20) : 24;
  if (scrollBrief && briefPanel.offsetHeight + margin > tour.firstElementChild.offsetHeight) {
    scrollBrief = false;
    tour.classList.remove("scrolling");
  }
  if (briefStep < 0) displayBrief(0);
}
function drawBrief() {
  const box = tour.getBoundingClientRect();
  if (!reduced.matches) tour.classList.toggle("in-view", box.top < innerHeight * 0.55 && box.bottom > 0);
  if (box.top > innerHeight || box.bottom < 0) return;
  if (scrollBrief) {
    const f = progress(tour);
    displayBrief(Math.min(choices.length - 1, Math.floor(f * choices.length)));
  }
  if (!reduced.matches) {
    const u = ease(interval(box.top / innerHeight, 0.14, 0.88));
    const amount = vivid ? u * 1.9 : u;
    paint(
      briefCard,
      `translate3d(0,${amount * 65}px,0) rotateX(${amount * 10}deg) rotateY(${-amount * 8}deg) scale(${1 - amount * 0.075})`,
      1 - u * 0.75,
    );
  } else briefCard.removeAttribute("style");
}
const toggleMenu = $(".menu-toggle"),
  menu = $(".links");
function openMenu(open) {
  toggleMenu.setAttribute("aria-expanded", String(open));
  toggleMenu.setAttribute("aria-label", open ? "소개 메뉴 닫기" : "소개 메뉴 열기");
  menu.classList.toggle("open", open);
}
toggleMenu.onclick = () => openMenu(!menu.classList.contains("open"));
const motionButtons = all(".motion-choice button");
motionButtons.forEach((button) => {
  button.onclick = () => {
    preferVivid = button.dataset.motion === "strong";
    try {
      localStorage.setItem(motionKey, button.dataset.motion);
    } catch {}
    layout();
    toggleMenu.focus({ preventScroll: true });
  };
});
document.addEventListener("click", (e) => {
  if (!toggleMenu.contains(e.target)) openMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    openMenu(false);
    toggleMenu.focus();
  }
});
document.addEventListener("focusin", (e) => {
  if (!head.contains(e.target)) openMenu(false);
});

const end = $(".end"),
  board = $(".board"),
  compare = $(".compare"),
  spread = $(".spread"),
  bridge = $(".bridge"),
  phone = $(".phone"),
  cards = all(".row .card"),
  chartBars = all(".large i"),
  types = all(".type"),
  navLinks = all(".links a");

// Native horizontal swipes and arrow buttons can move the row independently.
// Start the next vertical movement from that card, without moving the page.
let anchor, writtenX, galleryMax;
function styleCards() {
  if (!galleryMax) return;
  const fraction = row.scrollLeft / galleryMax;
  // Several cards fit across a monitor. Turn them by distance from the viewport centre.
  const center = row.scrollLeft + row.clientWidth / 2;
  const width = cards[0].offsetWidth;
  const firstCenter = cards[0].offsetLeft + width / 2;
  const spacing = cards[1].offsetLeft - cards[0].offsetLeft;
  gallery.style.setProperty("--position", clamp(fraction) * 100 + "%");
  cards.forEach((card, i) => {
    const distance = handheld
      ? fraction * (cards.length - 1) - i
      : (center - firstCenter - i * spacing) / (width * 1.65);
    const side = Math.max(-1, Math.min(1, distance));
    card.style.setProperty("--away", Math.abs(side));
    card.style.setProperty("--side", side);
  });
}
row.addEventListener(
  "scroll",
  () => {
    if (!galleryMax || Math.abs(row.scrollLeft - writtenX) < 1) return;
    writtenX = row.scrollLeft;
    anchor = { at: progress(gallery), value: clamp(row.scrollLeft / galleryMax) };
    styleCards();
  },
  { passive: true },
);

function drawCards(g) {
  if (!galleryMax || g === last) return;
  last = g;
  const start = 0.065,
    stop = 0.935;
  if ((g === 0 || g === 1) && anchor?.at !== g) anchor = null;
  let fraction = interval(g, start, stop);
  if (anchor) {
    const { at, value } = anchor;
    fraction =
      g === at
        ? value
        : g > at
          ? value + (1 - value) * interval(g, at, Math.max(stop, at + 0.04))
          : value * interval(g, Math.min(start, at - 0.04), at);
  } else if (handheld) {
    // Give each of the five cards a short, stationary reading interval.
    const x = fraction * (cards.length - 1);
    fraction = (Math.floor(x) + ease(interval(x % 1, 0.105, 0.895))) / (cards.length - 1);
  }
  writtenX = Math.round(fraction * galleryMax);
  row.scrollLeft = writtenX;
  styleCards();
}

let previousHero, previousBoard, previousCards, previousEnd, previousStory;
function drawPanels(y, h, q, g, a) {
  // Skip off-screen work on long swipes and direct section links.
  const k = ease(clamp(y / $(".hero").offsetHeight));
  if (k !== previousHero) {
    previousHero = k;
    // Bring the hourly forecast forward, then tip it away as the phone arrives.
    const lift = vivid ? Math.sin(Math.PI * ease(interval(k, 0, 0.62))) : 0;
    const tip = vivid ? ease(interval(k, 0.26, 0.92)) : 0;
    paint($(".photo img"), `scale(${1 + k * (vivid ? 0.46 : 0.19)})`);
    paint($(".copy"), `translateY(${-k * (vivid ? 86 : 42)}px)`, 1 - interval(k, 0.1, 0.54));
    paint(
      $(".pass"),
      `perspective(900px) translateY(${-k * 62 - lift * 32}px) rotateX(${tip * 26}deg)
       scale(${1 - k * 0.055 + lift * 0.11 - tip * 0.16})`,
      1 - interval(k, 0.66, 1),
    );
  }
  const top = compare.getBoundingClientRect().top;
  const position = clamp((h - top) / (h + compare.offsetHeight));
  if (position !== previousBoard) {
    previousBoard = position;
    const intro = ease(interval(1 - top / h, 0.12, 0.56));
    const titleX = vivid ? (intro - 1) * 25 : 0;
    paint($(".stage > div"), `translate3d(${titleX}%,${(1 - intro) * 35}px,0)`, 0.18 + 0.82 * intro);
    const rise = handheld
      ? ease(interval(1 - (top + board.offsetTop) / h, 0.02, 0.64))
      : ease(interval(1 - top / h + q, 0.32, 1.32));
    const tilt = (1 - rise) * (vivid ? 1.85 : 1);
    paint(
      board,
      `translate3d(${vivid ? tilt * 12 : 0}%,${tilt * 58}px,0)
       rotateX(${tilt * 17}deg) rotateY(${-tilt * 10}deg) scale(${1 - 0.09 * tilt})`,
      0.24 + 0.76 * rise,
    );
    // On small phones the bars enter well after the top edge of the board.
    const seen = handheld
      ? interval(1 - $(".large").getBoundingClientRect().top / h, 0, 0.34)
      : interval(1 - top / h + q, 0.82, 1.86);
    chartBars.forEach((bar, i) => {
      const delay = i * (vivid ? 0.026 : 0.012);
      const growth = ease(interval(seen, delay, (vivid ? 0.4 : 0.72) + delay));
      bar.style.transform = `scaleY(${0.04 + 0.96 * growth})`;
    });
  }
  const enter = ease(interval(1 - gallery.getBoundingClientRect().top / h, 0.08, 0.75));
  if (enter !== previousCards) {
    previousCards = enter;
    paint($(".gallery .line"), "translateY(" + (1 - enter) * 36 + "px)", 0.18 + 0.82 * enter);
    const reach = (1 - enter) * (handheld ? (vivid ? 56 : 22) : 32);
    paint(row, `translate3d(${reach}vw,0,0) scale(${vivid ? 0.8 + enter * 0.2 : 1})`, 0.15 + 0.85 * enter);
  }
  drawCards(g);

  // Keep the aperture opening through the first half of the desktop pin.
  const entering = 1 - end.getBoundingClientRect().top / h;
  const approach = handheld ? entering : (entering + a * 0.5) * 0.78;
  const reveal = ease(interval(entering, 0.08, 1.25));
  // Continue the camera move while the passage is pinned, even after it fills the screen.
  const frame = vivid ? clamp(approach / 1.2) + a : reveal;
  if (frame === previousEnd) return;
  previousEnd = frame;
  const aperture = vivid ? ease(interval(approach, 0.25, 0.94)) : reveal;
  const side = (1 - aperture) * (vivid ? 36 : 12);
  end.firstElementChild.style.clipPath =
    `inset(${(1 - aperture) * 15}% ${side}% round ${(1 - aperture) * 52}px)`;
  const zoom = vivid ? 1.55 - 0.55 * aperture + 0.23 * ease(a) : 1.26 - 0.26 * reveal;
  paint($(".photoend"), `scale(${zoom})`, 0.66);
  [$(".end .wrap > img"), $(".end h2"), $(".end-actions")].forEach((el, i) => {
    const f = vivid
      ? ease(interval(approach, 0.56 + i * 0.16, 0.94 + i * 0.1))
      : ease(interval(reveal + a * 0.24, 0.19 + i * 0.14, 0.68 + i * 0.1));
    const scale = vivid && !i ? 0.42 + 0.58 * f : 1;
    const inset = vivid ? side * (i ? 0.6 : 1.1) : 0;
    paint(el, `translate3d(${inset}vw,${(1 - f) * (vivid ? 100 : 49)}px,0) scale(${scale})`, f);
  });
}

function handOffKori(p) {
  const lift = handheld ? 0.735 : 0.55;
  const flying = p > lift;
  sticker.style.opacity = flying ? 0 : 1;
  float.style.opacity = flying ? 1 : 0;
  if (!flying) return;

  const travel = ease(interval(p, lift, handheld ? 0.866 : 0.78));
  const pin = story.firstElementChild.getBoundingClientRect();
  const target = handheld ? Math.min(124, innerWidth * 0.29) : Math.min(155, innerWidth * 0.117);
  let x = innerWidth / 2, y = pin.height * (handheld ? 0.325 : 0.27), scale = 1;
  const arc = Math.sin(travel * Math.PI);
  if (travel < 1) {
    const box = sticker.getBoundingClientRect();
    x += (box.left + box.width / 2 - x) * (1 - travel);
    y += (box.top + box.height / 2 - pin.top - y) * (1 - travel);
    scale = travel + box.width / target * (1 - travel);
    if (vivid) {
      x -= arc * innerWidth * (handheld ? 0.18 : 0.085);
      y -= arc * pin.height * 0.09;
      scale *= 1 + arc * 0.35;
    }
  }
  float.style.width = target + "px";
  float.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${-18 * arc}deg) scale(${scale})`;
}

function draw() {
  drawBrief();
  let y = scrollY,
    h = innerHeight,
    p = progress(story),
    q = progress($(".compare")),
    g = progress(gallery),
    a = progress($(".end"));
  navLinks.forEach((e, i) =>
    e.classList.toggle(
      "now",
      i ===
        (y + innerHeight * 0.38 < compare.offsetTop
          ? 0
          : y + innerHeight * 0.38 < gallery.offsetTop
            ? 1
            : y + innerHeight * 0.38 < end.offsetTop
              ? 2
              : 3),
    ),
  );
  if (simple && !handheld) return;
  drawPanels(y, h, q, g, a);

  const entry = ease(clamp(story.getBoundingClientRect().top / h));
  if (previousStory === p - entry) return;
  previousStory = p - entry;
  const t = handheld ? ease(interval(p, 0.735, 0.855)) : ease(interval(p, 0.555, 0.74));
  const first = handheld ? 0.245 : 0.18,
    gap = handheld ? 0.245 : 0.19;
  setStep(p < first ? 0 : p < first + gap ? 1 : 2);
  paint(spread, "translateY(" + (entry * 60 - t * 145) + "px)", vivid ? 1 - ease(interval(t, 0, 0.82)) : 1 - t);
  spread.inert = t > 0.7;
  const radius = handheld && vivid ? 0.065 : 0.045;
  const transition = (center) => ease(interval(p, center - radius, center + radius));
  const next = transition(first), final = transition(first + gap);
  // The device turns with the swipe and is square to the reader on each stop.
  const yaw = vivid ? 19 * Math.sin(next * Math.PI) : 0;
  const pitch = vivid ? 16 * Math.sin(final * Math.PI) : 0;
  const into = entry * (vivid ? 1.8 : 1);
  const scale = 1 - into * 0.18 - t * (vivid ? 0.32 : 0.12) - (yaw + pitch) * 0.004;
  paint(phone, `perspective(900px) rotateX(${into * 17 - pitch}deg) rotateY(${yaw - into * 14}deg) scale(${scale})`);
  screens.forEach((el, i) => {
    const s = i === 0 ? 1 : i === 1 ? next : final;
    const f = i === 0 ? next : i === 1 ? final : 0;
    // Forecast → wait time moves sideways. Destinations rise from the bottom.
    const shift = 106 * (1 - s - f);
    const vertical = vivid && (i === 2 || (i === 1 && final > 0));
    const start = Math.max(0, -shift), stop = Math.max(0, shift);
    el.style.clipPath = vertical ? `inset(${start}% 0 ${stop}% 0)` : `inset(0 ${stop}% 0 ${start}%)`;
    const slide = vertical ? `translateY(${shift}%)` : `translateX(${shift}%)`;
    paint(el, slide, 1 - 0.22 * Math.abs(1 - s - f));
  });
  handOffKori(p);
  if (handheld) paint(bridge, "translateY(" + 28 * (1 - t) + "px)", interval(p, vivid ? 0.818 : 0.795, 0.86));
  else paint(bridge, "translateY(" + (story.firstElementChild.offsetHeight * 0.09 + 55 * (1 - t)) + "px)", interval(p, 0.67, 0.745));
  types.forEach((e, i) => {
    const f = handheld
      ? interval(p, 0.836 + i * 0.065, 0.901 + i * 0.065)
      : interval(p, 0.738 + i * 0.11, 0.848 + i * 0.11);
    e.style.setProperty("--cut", 100 * f + "%");
    e.querySelector("i").style.opacity = f > 0 && f < 1 ? 1 : 0;
  });
}
function layout() {
  const wasMobile = handheld;
  const wasSimple = simple;
  const wasVivid = vivid;
  handheld = phoneViewport.matches && !reduced.matches;
  simple = reduced.matches || narrow.matches;
  vivid = handheld ? preferVivid : !simple;
  document.body.classList.toggle("static", simple);
  document.body.classList.toggle("handheld", handheld);
  document.body.classList.toggle("vivid", vivid);
  motionButtons.forEach((el) => el.setAttribute("aria-pressed", String(preferVivid === (el.dataset.motion === "strong"))));
  if (wasMobile !== handheld || wasSimple !== simple || wasVivid !== vivid || active < 0) {
    all(
      ".pin,.spread,.phone,.photo img,.pass,.copy,.sticker,.float,.screen,.bridge,.type,.type i,.board," +
        ".stage > div:first-child,.gallery .wrap.line,.row,.end .wrap,.photoend,.end .wrap > img,.end h2,.end-actions",
    ).forEach((e) => e.removeAttribute("style"));
    chartBars.forEach((bar) => bar.style.removeProperty("transform"));
    briefCard.removeAttribute("style");
    spread.inert = false;
    setStep(0);
  }
  setupBrief();
  gallery.classList.toggle("pinned", handheld);
  const pin = gallery.firstElementChild;
  // Avoid cutting off a row or its controls with enlarged system text.
  if (handheld && pin.scrollHeight > pin.clientHeight + 1) gallery.classList.remove("pinned");
  const max = !simple || gallery.classList.contains("pinned") ? row.scrollWidth - row.clientWidth : 0;
  if (max !== galleryMax || wasMobile !== handheld) anchor = null;
  galleryMax = max;
  previousHero = previousBoard = previousCards = previousEnd = previousStory = undefined;
  last = -1;
  draw();
  arrowState();
}
if ("IntersectionObserver" in window) {
  let observer = new IntersectionObserver(
    (list) =>
      list.forEach((x) => {
        if (x.isIntersecting) x.target.classList.add("visible");
      }),
    { rootMargin: "0px 0px -5% 0px" },
  );
  all(".phone,.steps,.bridge,.stage>.board,.gallery .row,.end .wrap").forEach((x) => {
    x.classList.add("appear");
    observer.observe(x);
  });
}
$('.links a[href="#forecast"]').onclick = (e) => {
  if (!simple) {
    e.preventDefault();
    window.scrollTo({
      top: compare.offsetTop - head.offsetHeight + 0.7 * dist($(".compare")),
      behavior: "smooth",
    });
  }
};
let tick = false;
addEventListener(
  "scroll",
  () => {
    if (!tick) {
      tick = true;
      requestAnimationFrame(() => {
        tick = false;
        draw();
      });
    }
  },
  { passive: true },
);
addEventListener("resize", layout);
reduced.addEventListener("change", layout);
document.fonts.ready.then(layout);
layout();
