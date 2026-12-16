"""Copy only the live employee client and original brand assets into a native build."""
import shutil
import sys
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
target = Path(sys.argv[1]).resolve()
assets = ["live.html", "live.js", "resources.js", "worker-data.js", "visual.css", "sheets.js",
          "live.css", "kori-welcome.webp", "fonts/PretendardVariable.woff2", "fonts/OFL.txt"]
models = ["airport-models/v14/" + zone + "_day-390.webp" for zone in ("T1", "T2", "CONCOURSE", "OVERVIEW_LANDSCAPE")]
for name in models + ["worker-preview/" + asset for asset in assets] + [
        "fonts/koretail-sans-variable.woff2", "favicon-20261216.svg"]:
    dest = target / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(root / "public" / name, dest)
# Android owns the reader UI. Continue to share the validators, theme and service tour.
for item in (root / "native/worker/android/screen").iterdir():
    if item.is_file():
        shutil.copyfile(item, target / "worker-preview" / item.name)
for name in ("ionicons-MIT.txt", "PRETENDARD-OFL-1.1.txt"):
    shutil.copyfile(root / "docs/licenses" / name, target / "worker-preview/fonts" / name)
# Native apps use the live service. Historic preview records are never bundled.
html = target / "worker-preview/live.html"
html.write_text(html.read_text().replace('<script defer src="./operating-content.js"></script>', '')
                .replace('<head>', '<head><meta name="koretail-native" content="true">'))

subprocess.run([sys.executable, "-X", "utf8", str(root / "native/worker" / "service-guide/bundle.py"), str(target), "android"], check=True)

# The shared tour's ordinary briefing links now have an Android reader.
guide = target / "worker-preview/service-guide.html"
guide.write_text(guide.read_text().replace(' href="https://koretaildata.com/ko?insight=briefing"', ' href="./live.html#briefing"'))
