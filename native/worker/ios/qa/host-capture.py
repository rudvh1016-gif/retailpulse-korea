"""Read-only device screenshots from the installed Release app when a hosted XCTest confirms its visible panel."""
import csv
import json
import os
from pathlib import Path
import re
import subprocess
import time

out = Path("evidence").resolve()
qa = out / "qa"
shots = out / "screens"
for path in [qa, shots]:
    path.mkdir(parents=True, exist_ok=True)
temp = Path(os.environ["RUNNER_TEMP"])
bundle = "com.koretaildata.worker.candidate"
names = {"01-home", "02-terminal", "03-countries", "04-briefing", "05-search"}
def cmd(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)

def sim(*args):
    return cmd("xcrun", "simctl", *args, capture_output=True).stdout.strip()

def capture(udid, label, model, runtime):
    raw = temp / (label + ".png")
    sim("io", udid, "screenshot", str(raw))
    if label not in names:
        raw.rename(qa / (label + ".png"))
        return
    dest = shots / (label + ".jpg")
    cmd("sips", "-s", "format", "jpeg", "-s", "formatOptions", "96", str(raw), "--out", str(dest), capture_output=True)
    info = cmd("sips", "-g", "pixelWidth", "-g", "pixelHeight", str(dest), capture_output=True).stdout
    width, height = map(int, re.findall(r"pixel(?:Width|Height):\s*(\d+)", info))
    if (width, height) not in {(1320,2868),(1290,2796),(1260,2736),(1284,2778),(1242,2688)}:
        raise ValueError("Unrecognized large-display screenshot dimensions")
    with (out / "screens.csv").open("a") as log:
        csv.writer(log).writerow([dest.name, model, runtime, width, height])
    print("IPHONE_CAPTURE",dest.name,model,runtime,width,height,flush=True)

def run_device(model, udid, runtime, kind):
    state = subprocess.run(["xcrun","simctl","boot",udid],capture_output=True)
    if state.returncode and udid not in sim("list","devices","booted"):
        raise RuntimeError("Cannot boot " + model)
    sim("bootstatus",udid,"-b")
    sim("status_bar",udid,"override","--time","9:41")
    sim("ui",udid,"appearance","light")
    sim("install",udid,str(sim_app))
    sim("launch",udid,bundle,"-AppleLanguages","(ko)")
    folder = Path(sim("get_app_container",udid,bundle,"data")) / "Documents/iphone-review"
    deadline = time.monotonic()+360
    handled = set()
    try:
        while not (folder / "complete").exists():
            if time.monotonic() > deadline:
                raise TimeoutError("Installed app test deadline: "+model)
            if (folder / "request").exists():
                name = (folder / "request").read_text().strip()
                if name not in handled:
                    if name in names | {"small-home","dark-large"}:
                        capture(udid,name,model,runtime)
                    elif name == "appearance":
                        sim("ui",udid,"appearance","dark")
                        sim("ui",udid,"content_size","accessibility-extra-large")
                    elif name == "external":
                        time.sleep(4)
                        sim("launch",udid,bundle)
                    else:
                        raise ValueError("Unknown test request: "+name)
                    handled.add(name)
                    (folder / (name + ".done")).touch()
            time.sleep(0.35)
    finally:
        log = folder / "results.log"
        if log.exists():
            text = log.read_text()
            (qa / (kind + "-results.txt")).write_text(text)
            print(text,flush=True)
    return int((folder / "complete").read_text())

# The device archive is already complete. Only the simulator compilation below receives the QA driver.
# It acts on the displayed Release view and has no fixtures or alternate screen implementation.
from hashlib import sha256
swift = Path("native/worker/ios/Koretail.swift")
original = swift.read_text()
anchor = "        web.loadFileURL(entry, allowingReadAccessTo: root)"
if original.count(anchor) != 1:
    raise RuntimeError("Unknown iPhone entrypoint")
probe = Path("native/worker/ios/qa/ReleaseProbe.swift").read_text()
try:
    swift.write_text(original.replace(anchor,anchor+"\n        Task { @MainActor in await IPhoneReleaseProbe(web: web).start() }") + "\n" + probe)
    cmd("xcodebuild","-quiet","-project","native/worker/ios/Koretail.xcodeproj","-scheme","Koretail",
        "-configuration","Release","-destination","generic/platform=iOS Simulator","-derivedDataPath",str(temp / "iphone-probe"),
        "CODE_SIGNING_ALLOWED=NO","build")
finally:
    swift.write_text(original)
sim_app = temp / "iphone-probe/Build/Products/Release-iphonesimulator/Koretail.app"
def fingerprints(root):
    return {str(path.relative_to(root)):sha256(path.read_bytes()).hexdigest() for path in root.rglob("*") if path.is_file()}
device_web = temp / "Koretail.xcarchive/Products/Applications/Koretail.app/Web"
if not device_web.is_dir() or fingerprints(device_web)!=fingerprints(sim_app/"Web"):
    raise RuntimeError("Release simulator UI resources differ from the device archive")
print("IPHONE_OK simulator/device UI asset hashes match",flush=True)

devices = json.loads(sim("list","devices","available","-j"))["devices"]
def runtime_version(key):
    return tuple(map(int,re.findall(r"\d+",key.split("iOS-")[-1])))
rows = [(runtime_version(key),d["name"],d["udid"],key) for key,group in devices.items() if "iOS-" in key for d in group if d["name"].startswith("iPhone")]
_,model,udid,runtime = max(row for row in rows if "Pro Max" in row[1])
(out / "device.txt").write_text(model+"\n"+runtime+"\n"+udid+"\n")
with (out / "screens.csv").open("w") as log:
    csv.writer(log).writerow(["file","device","runtime","width","height"])
large = run_device(model,udid,runtime,"large")
sim("shutdown",udid)
compact = [row for row in rows if re.search(r"iPhone SE|mini",row[1])]
if not compact:
    try:
        new = sim("create","KORETAIL compact SE","com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation",runtime)
        compact = [(runtime_version(runtime),"iPhone SE (3rd generation)",new,runtime)]
    except subprocess.CalledProcessError:
        print("IPHONE_COMPACT_RUNTIME_UNAVAILABLE",flush=True)
small = 0
if compact:
    _,model,udid,runtime = max(compact)
    small = run_device(model,udid,runtime,"compact")
if large or small or {p.stem for p in shots.glob("*.jpg")} != names:
    raise SystemExit("One or more iPhone checks incomplete; see evidence/qa")
