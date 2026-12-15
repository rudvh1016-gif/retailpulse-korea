// The introduction is self-contained. Never block access when storage is unavailable.
try {
  localStorage.setItem("koretail:service-guide:seen", "1");
  sessionStorage.setItem("koretail:service-guide:session", "1");
} catch {}
const smallMotion = () =>
  matchMedia("(max-width:780px) and (min-height:675px) and (prefers-reduced-motion:no-preference)").matches;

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
  narrow = matchMedia("(max-width:780px), (max-height:675px)"),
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
      smallMotion()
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
function draw() {
  let y = scrollY,
    h = innerHeight,
    p = progress(story),
    q = progress($(".compare")),
    g = progress(gallery),
    a = progress($(".end"));
  all(".links a").forEach((e, i) =>
    e.classList.toggle(
      "now",
      i ===
        (y + innerHeight * 0.38 < $(".compare").offsetTop
          ? 0
          : y + innerHeight * 0.38 < gallery.offsetTop
            ? 1
            : 2),
    ),
  );
  if (simple) {
    if (smallMotion()) {
      const t = ease(interval(p, 0.82, 0.94));
      setStep(p < 0.28 ? 0 : p < 0.56 ? 1 : 2);
      paint($(".spread"), "translateY(" + -t * 45 + "px)", 1 - t);
      $(".spread").inert = t > 0.65;
      paint(float, "translate(-50%," + (10 - t * 60) + "%) rotate(" + -15 * (1 - t) + "deg)", t);
      $(".bridge").style.opacity = t;
      all(".type").forEach((e, i) => {
        const v = interval(p, 0.89 + i * 0.05, 0.94 + i * 0.05);
        e.style.setProperty("--cut", 100 * v + "%");
        e.querySelector("i").style.opacity = v > 0 && v < 1 ? 1 : 0;
      });
      const tilt = interval($(".board").getBoundingClientRect().top / h, 0.32, 0.96);
      $(".board").style.setProperty(
        "--tilt",
        "perspective(1000px) rotateX(" + tilt * 10 + "deg) rotateY(" + tilt * -7 + "deg)",
      );
    }
    return;
  }

  let k = clamp(y / h);
  paint($(".photo img"), "scale(" + (1 + k * 0.09) + ")");
  paint($(".pass"), "translateY(" + -k * 95 + "px)", 1 - interval(k, 0.48, 0.87));
  paint($(".copy"), "translateY(" + -k * 36 + "px)", 1 - interval(k, 0.25, 0.85));
  let t = ease(interval(p, 0.555, 0.74)),
    n = p < 0.18 ? 0 : p < 0.37 ? 1 : 2;
  setStep(n);
  let entry = 1 - ease(clamp((h - story.getBoundingClientRect().top) / h));
  paint($(".spread"), "translateY(" + (entry * 60 - t * 145) + "px)", 1 - t);
  $(".spread").inert = t > 0.7;
  screens.forEach((el, i) => {
    let s = i ? interval(p, 0.155 + (i - 1) * 0.19, 0.205 + (i - 1) * 0.19) : 1;
    let f = i < 2 ? interval(p, 0.155 + i * 0.19, 0.205 + i * 0.19) : 0;
    paint(el, "translateY(" + (25 * (1 - s) - 22 * f) + "px)", Math.min(s, 1 - f));
  });
  let box = sticker.getBoundingClientRect(),
    pin = story.firstElementChild.getBoundingClientRect(),
    travel = ease(interval(p, 0.55, 0.78)),
    size = box.width + travel * (Math.min(155, innerWidth * 0.117) - box.width),
    cx = box.left + box.width / 2,
    cy = box.top + box.height / 2 - pin.top;
  sticker.style.opacity = p > 0.55 ? 0 : 1;
  float.style.width = size + "px";
  float.style.left = cx + (innerWidth * 0.5 - cx) * travel - size / 2 + "px";
  float.style.top = cy + (pin.height * 0.27 - cy) * travel - size / 2 + "px";
  paint(float, "rotate(" + -18 * Math.sin(travel * Math.PI) + "deg)", p > 0.55 ? 1 : 0);
  paint($(".bridge"), "translateY(" + (pin.height * 0.09 + 55 * (1 - t)) + "px)", interval(p, 0.67, 0.745));
  all(".type").forEach((e, i) => {
    let f = interval(p, 0.738 + i * 0.11, 0.848 + i * 0.11);
    e.style.setProperty("--cut", 100 * f + "%");
    e.querySelector("i").style.opacity = f > 0 && f < 1 ? 1 : 0;
  });
  let m = ease(interval(q, 0, 0.65));
  paint(
    $(".board"),
    "translate3d(" +
      (1 - m) * innerWidth * 0.13 +
      "px," +
      (1 - m) * h * 0.16 +
      "px,0) rotateX(" +
      (1 - m) * 12 +
      "deg) rotateY(" +
      (m - 1) * 10 +
      "deg) scale(" +
      (1.09 - 0.09 * m) +
      ")",
  );
  $(".board").style.transformOrigin = "center top";
  if (g !== last) {
    row.scrollLeft = interval(g, 0.065, 0.935) * (row.scrollWidth - row.clientWidth);
    last = g;
    arrowState();
  }
  let f = ease(interval(a, 0, 0.86));
  $(".end .pin").style.clipPath =
    "inset(" + (1 - f) * 12 + "% " + (1 - f) * 19 + "% round " + (1 - f) * 48 + "px)";
  paint($(".end .wrap"), "translateY(" + (1 - f) * 46 + "px)", 0.14 + 0.86 * f);
}
function layout() {
  let was = simple;
  simple = reduced.matches || narrow.matches;
  document.body.classList.toggle("static", simple);
  last = -1;
  if (simple) {
    all(".pin,.spread,.photo img,.pass,.copy,.sticker,.screen,.bridge,.type,.board,.end .wrap").forEach((e) =>
      e.removeAttribute("style"),
    );
    $(".spread").inert = false;
    if (!was || active < 0) setStep(0);
  }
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
      top: $(".compare").offsetTop - head.offsetHeight + 0.7 * dist($(".compare")),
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
