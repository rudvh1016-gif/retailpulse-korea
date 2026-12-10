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
names = {"01-home", "02-terminal", "03-countries", "04-briefing"}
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
    log = qa / (kind + "-xctest.log")
    args = ["xcodebuild","-project","native/worker/ios/Koretail.xcodeproj","-scheme","IPhoneReview",
            "-configuration","Release","-destination","id="+udid,"-derivedDataPath",str(temp / "iphone-hosted"),
            "-parallel-testing-enabled","NO","-only-testing:IPhoneReviewTests","CODE_SIGNING_ALLOWED=NO","test"]
    code = 1
    with log.open("w") as output:
        process = subprocess.Popen(args,stdout=output,stderr=subprocess.STDOUT)
        try:
            deadline = time.monotonic()+1000
            folder = None
            handled = set()
            while process.poll() is None:
                if time.monotonic() > deadline:
                    raise TimeoutError("Hosted test deadline: "+model)
                if folder is None or not folder.exists():
                    result = subprocess.run(["xcrun","simctl","get_app_container",udid,bundle,"data"],capture_output=True,text=True)
                    if result.returncode==0:
                        folder = Path(result.stdout.strip()) / "Documents/iphone-review"
                if folder and (folder / "request").exists():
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
                            raise ValueError("Unknown test request")
                        handled.add(name)
                        (folder / (name + ".done")).touch()
                time.sleep(0.35)
            code = process.returncode
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=20)
            diagnostic = log.read_text(errors="replace").splitlines()
            for line in diagnostic:
                if any(token in line for token in ("IPHONE_", "error:", "failed", "Executed ", "TEST SUCCEEDED", "TEST FAILED")):
                    print(line[:1200],flush=True)
    return code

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
