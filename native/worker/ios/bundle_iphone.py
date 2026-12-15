"""Build the iPhone client from its own screens and the shared worker data contract."""
from html import escape
from pathlib import Path
import json
import re
import shutil
import sys
import subprocess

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
for asset in ("live.html", "live.js", "strings.js", "approved-ui.css"):
    shutil.copyfile(here / asset, screens / asset)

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

subprocess.run([sys.executable, str(here.parent / "service-guide/bundle.py"), str(target), "ios"], check=True)
