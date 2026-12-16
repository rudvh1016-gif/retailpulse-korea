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
# Native apps use the live service. Historic preview records are never bundled.
html = target / "worker-preview/live.html"
html.write_text(html.read_text().replace('<script defer src="./operating-content.js"></script>', '')
                .replace('<head>', '<head><meta name="koretail-native" content="true">'))

subprocess.run([sys.executable, str(root / "native/worker" / "service-guide/bundle.py"), str(target), "android"], check=True)
