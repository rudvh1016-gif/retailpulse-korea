"""Package the shared employee client, offline support pages and asset notices for iPhone."""
import re
import shutil
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[2]
target = Path(sys.argv[1]).resolve()
subprocess.run([sys.executable, str(here.parent / "bundle.py"), str(target)], check=True)
entry = target / "worker-preview/live.html"
html = entry.read_text()
for slug, old in (("support", "worker-help"), ("privacy", "worker-privacy")):
    dest = target / "worker-iphone" / (slug + ".html")
    dest.parent.mkdir(exist_ok=True)
    source = root / "public" / "worker-iphone" / dest.name
    content = source.read_text().replace("<footer>", '<footer><a href="../worker-preview/live.html">근무 홈으로</a> · ')
    if slug == "support":
        content = content.replace("</footer>", ' · <a href="licenses.html">글꼴·아이콘 이용 고지</a></footer>')
    dest.write_text(content)
    html, count = re.subn(r'href="https://github\.com/[^"]*/' + old + r'\.md"', 'href="../worker-iphone/' + dest.name + '"', html)
    if count != 1:
        raise SystemExit("Missing help link: " + old)
# iPhone-only design alignment; the shared live and Android assets remain untouched.
stylesheet = '<link rel="stylesheet" href="./visual.css">'
if html.count(stylesheet) != 1:
    raise SystemExit("Missing shared visual stylesheet marker")
shutil.copyfile(here / "approved-ui.css", entry.parent / "approved-ui.css")
html = html.replace(stylesheet, stylesheet + '<link rel="stylesheet" href="./approved-ui.css">')
entry.write_text(html)
notices = sorted((root / "docs/licenses").glob("*OFL*.txt")) + [
    root / "docs/licenses/famicons-MIT.txt", root / "docs/licenses/ionicons-MIT.txt"]
from html import escape
items = "".join("<h2>" + escape(p.name) + "</h2><pre style='white-space:pre-wrap'>" + escape(p.read_text()) + "</pre>" for p in notices)
(target / "worker-iphone/licenses.html").write_text('<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>이용 고지</title><h1>글꼴·아이콘 이용 고지</h1>' + items + '<a href="support.html">도움말로</a></html>')
for item in target.rglob("*"):
    if item.name in {"index.html","operating-content.js"}:
        raise SystemExit("Preview artifact in iPhone bundle: " + item.name)
    if item.suffix in {".js",".html"} and re.search(r"(?<!\d)4,?213(?!\d)",item.read_text()):
        raise SystemExit("Design sample count in iPhone bundle: " + item.name)
