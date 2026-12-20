"""Assemble a private working copy of the Korean Play submission materials."""
import re
import shutil
import subprocess
import sys
from html import escape
from pathlib import Path

import markdown


def render_guide(source, destination):
    base = "https://github.com/rudvh1016-gif/retailpulse-korea/tree/codex/android-play-closed-1217/"
    body = markdown.markdown(source.read_text(encoding="utf-8"), extensions=["tables", "sane_lists"])

    def local_link(match):
        path = match.group(1)
        if path.startswith("../"):
            path = (source.parent / path).resolve().relative_to(Path.cwd()).as_posix()
            return 'href="' + base + path + '"'
        return 'href="' + re.sub(r"\.md(?=#|$)", ".html", path) + '"'

    body = re.sub(r'href="(?!https?://)([^"]+)"', local_link, body)
    title = escape(source.stem)
    page = f"""<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>{title}</title>
<style>body{{font:17px/1.65 system-ui,sans-serif;color:#1b2939;max-width:54rem;margin:2rem auto;padding:0 1rem}}
a{{color:#064b94}}li{{margin:.35rem 0}}table{{display:block;overflow:auto;border-collapse:collapse}}
td,th{{border:1px solid #cad4df;padding:.5rem;text-align:left}}code,a{{overflow-wrap:anywhere}}</style>
<main><a href="../먼저열기.html">처음으로</a>{body}</main></html>"""
    destination.write_text(page, encoding="utf-8")


def build(bundle, inspection, folder):
    folder.mkdir(parents=True, exist_ok=False)
    guides = Path("docs/android-play")
    docs = folder / "등록자료"
    docs.mkdir()
    for source in guides.glob("*.md"):
        render_guide(source, docs / (source.stem + ".html"))
    for source in guides.glob("*.json"):
        shutil.copy2(source, docs)
    shutil.copytree(guides / "media", docs / "media")
    shutil.copytree(guides / "테스트양식", docs / "테스트양식")
    shutil.copy2(guides / "먼저열기.html", folder)
    shutil.copy2(bundle, folder / "코리테일-미서명.aab")
    shutil.copytree(inspection, folder / "빌드검사")
    project = Path("native/worker/android")
    tracked = subprocess.check_output(["git", "ls-files", "-z", "--", str(project)])
    for entry in tracked.decode("utf-8").split("\0"):
        if not entry:
            continue
        source = Path(entry)
        relative = source.relative_to(project)
        if relative.parts[0] == "qa":
            continue
        target = folder / "AndroidStudio" / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)


if __name__ == "__main__":
    build(*(Path(arg) for arg in sys.argv[1:]))
