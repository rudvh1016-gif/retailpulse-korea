"""Smoke-test the real APK offline without sending any message or touching a user account."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=32)

def find(**where):
    for _ in range(7):
        adb("shell","uiautomator","dump","/sdcard/screen.xml")
        xml = ET.fromstring(adb("exec-out","cat","/sdcard/screen.xml"))
        for node in xml.iter("node"):
            if all(node.get(key) == value for key,value in where.items()):
                return node
        time.sleep(1)
    print("Foreground packages", {n.get("package") for n in xml.iter("node")})
    raise AssertionError(where)

def first():
    return find(**{"class":"android.widget.CheckBox"})

def tap(node):
    x,y,end,bottom = map(int,re.findall(r"\d+",node.get("bounds")))
    adb("shell","input","tap",str((x+end)//2),str((y+bottom)//2))

def snapshot(name):
    Path(name+".png").write_bytes(adb("exec-out","screencap","-p"))

package = "com.koretaildata.worker.candidate"
def start():
    print(adb("shell","am","start","-W","-n",package+"/com.koretaildata.worker.BriefingActivity").decode())
    time.sleep(2)
    assert adb("shell","pidof",package).strip()

adb("install","-r","native/worker/android/app/build/outputs/apk/debug/app-debug.apk")
adb("shell","wm","dismiss-keyguard")
adb("shell","wm","density","360")
adb("shell","svc","wifi","disable")
adb("shell","svc","data","disable")
try:
    start()
    assert first().get("checked") == "false"
    snapshot("android-start")
    tap(first())
    assert first().get("checked") == "true"
    tap(find(text="T2"))
    assert first().get("checked") == "false"
    tap(find(text="T1"))
    assert first().get("checked") == "true"
    adb("shell","am","force-stop",package)
    start()
    assert first().get("checked") == "true"
    snapshot("android-restored")
    print("Offline launch, check, area isolation and app restart passed")
except Exception:
    snapshot("android-failure")
    print(adb("logcat","-d","-b","crash","-t","70").decode())
    raise
finally:
    adb("shell","wm","density","reset")
    adb("shell","svc","wifi","enable")
    adb("shell","svc","data","enable")
