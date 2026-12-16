"""Build the iPhone client from its own screens and the shared worker data contract."""
from html import escape
from pathlib import Path
import json
import os
import re
import shutil
import sys

here = Path(__file__).resolve().parent
root = here.parents[2]
target = Path(sys.argv[1]).resolve()
screens = target / "worker-preview"
pages = target / "worker-iphone"
screens.mkdir(parents=True, exist_ok=True)
pages.mkdir(parents=True, exist_ok=True)

# Keep the Android and public preview UI, example datasets and terminal renders out.
shared = root / "public/worker-preview"
for asset in ("worker-data.js", "kori.svg", "kori-welcome.webp", "fonts/PretendardVariable.woff2", "fonts/OFL.txt"):
    dest = screens / asset
    dest.parent.mkdir(exist_ok=True)
    shutil.copyfile(shared / asset, dest)
for asset in ("live.html", "live.js", "strings.js", "shift-writer.js", "approved-ui.css"):
    shutil.copyfile(here / asset, screens / asset)

# Build-time option only. Never take the rate mode from a URL or local storage.
rate_mode = os.environ.get("KORETAIL_IPHONE_RATE", "verified")
if rate_mode not in {"verified", "external"}:
    raise SystemExit("Unknown iPhone rate mode")
if rate_mode == "external":
    entry = screens / "live.html"
    html = entry.read_text()
    if html.count('<html lang="ko">') != 1:
        raise SystemExit("Check external-rate entry")
    entry.write_text(html.replace('<html lang="ko">', '<html lang="ko" data-external-rate>'))

# Exact provider names and IATA codes from the reviewed web reference.
table = json.loads((root / "config/airport-destinations.v1.json").read_text())
places = [[row[key] for key in ("name", "iata", "country", "en")]
          for row in table["destinations"] if row["country"] in table["groupOf"]]
(screens / "destinations.js").write_text("window.KoretailDestinations = " + json.dumps(places, ensure_ascii=False) + ";\n")

for slug in ("support", "privacy"):
    dest = pages / (slug + ".html")
    content = (root / "public/worker-iphone" / dest.name).read_text()
    if content.count("<footer>") != 1:
        raise SystemExit("Missing offline page footer in " + dest.name)
    content = content.replace("<footer>", '<footer><a href="../worker-preview/live.html">근무 홈으로</a> · ')
    if slug == "support":
        content = content.replace("</footer>", ' · <a href="licenses.html">글꼴 이용 고지</a></footer>')
    if rate_mode == "external":
        if slug == "privacy":
            old = "날짜별 항공편, 면세환율과 월별 여객 자료"
            if content.count(old) != 1:
                raise SystemExit("Reconcile the external-rate privacy notice")
            content = content.replace(old, "날짜별 항공편과 월별 여객 자료")
        content = content.replace("</main>", "<section><h2>면세환율 확인</h2><p>이 앱에서는 환율을 조회하거나 저장하지 않습니다. 면세환율에서 신라인터넷면세점을 누르면 기본 브라우저에서 해당 사이트가 열립니다.</p></section></main>")
    writer = ("브리핑의 공유할 문구에서 교대 인계나 본사 보고를 고르세요. 공항 자료와 자주 쓰는 문구를 선택하고 날짜별 상황·조치·요청을 작성합니다. 미리보기를 확인한 뒤 직접 공유하세요." if slug == "support" else
              "입력한 문구를 서버나 분석 서비스로 전송하지 않습니다. 이 기기에 저장을 선택하면 제목, 항목, 공통 문구와 날짜·구역별 기록이 삭제할 때까지 기기에 남습니다. 직접 공유하면 선택한 앱과 상대방이 내용을 받을 수 있습니다.")
    content = content.replace("</main>", "<section><h2>인계문과 본사 보고</h2><p>" + writer + " 이 양식 삭제 또는 근무 설정의 기기 데이터 초기화로 지울 수 있습니다. 고객 정보와 회사 기밀은 입력하지 마세요.</p></section></main>")
    dest.write_text(content)
license_text = escape((screens / "fonts/OFL.txt").read_text())
(pages / "licenses.html").write_text(
    '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    '<meta name="color-scheme" content="light dark"><title>이용 고지</title><h1>글꼴 이용 고지</h1>'
    '<a href="support.html">도움말로</a><pre lang="en" style="white-space:pre-wrap;overflow-wrap:anywhere">'
    + license_text + '</pre><a href="support.html">도움말로</a></html>')
for item in target.rglob("*"):
    if item.name in {"index.html", "operating-content.js"}:
        raise SystemExit("Preview artifact in iPhone bundle: " + item.name)
    if item.suffix in {".js", ".html"} and re.search(r"(?<!\d)4,?213(?!\d)", item.read_text()):
        raise SystemExit("Design sample count in iPhone bundle: " + item.name)
