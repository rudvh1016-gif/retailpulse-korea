"""Include a local introduction without shipping the public demo or remote code."""
import shutil
from pathlib import Path
import sys

source = Path(__file__).resolve().parent
screens = Path(sys.argv[1]).resolve() / "worker-preview"
assets = screens / "guide"
assets.mkdir(parents=True, exist_ok=True)
for item in ("guide.js", "guide.css", "entry.js", "lounge.webp", "passage.webp",
             "silver.webp", "terminal.webp", "walkway.webp"):
    shutil.copyfile(source / item, assets / item)
guide = (source / "service-guide.html").read_text()
home = screens / "live.html"
reader = home.read_text()
if sys.argv[2] == "android":
    # The Android country tab shows passengers, not flights. Use the detailed
    # flight page for this shortcut and its linked briefing for shift settings.
    guide = guide.replace('./live.html#countries', 'https://koretaildata.com/ko/airport-countries?mode=flights')
    guide = guide.replace('./live.html#guide', 'https://koretaildata.com/ko?insight=briefing')
    reader = reader.replace('</summary>', '</summary><a class="row" href="./service-guide.html">서비스 소개 <span aria-hidden="true">→</span></a>', 1)
    reader = reader.replace('<details id="notice">', """
<details id="more-intro"><summary>더보기</summary>
  <a class="row" href="./service-guide.html">서비스 소개 <span>→</span></a>
  <a class="row" href="./share-intro">서비스 소개 공유 <span>↗</span></a>
</details><details id="notice">""", 1)
    reader = reader.replace('<span>KORETAIL</span>', '<span><img src="./kori-welcome.webp" width="30" alt="" style="vertical-align:middle"> KORETAIL</span>', 1)
if "</head>" not in reader or "./service-guide.html" not in reader:
    raise ValueError("Missing live introduction entry")
home.write_text(reader.replace("</head>", '<script src="./guide/entry.js"></script></head>', 1))
(screens / "service-guide.html").write_text(guide)
