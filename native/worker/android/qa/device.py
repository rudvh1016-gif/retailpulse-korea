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

properties = (Path(__file__).resolve().parents[1] / 'gradle.properties').read_text().splitlines()
package = next(line.split('=',1)[1] for line in properties if line.startswith("koretailApplicationId="))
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
    adb("shell","am","force-stop",package)
    adb("shell","cmd","locale","set-app-locales",package,"--user","0","--locales","ko-KR")
    start()
    assert first().get("checked") == "true"
    find(text="근무 체크")
    snapshot("android-ko")
    tap(find(text="선택한 조 초기화"))
    tap(find(text="취소"))
    assert first().get("checked") == "true"
    tap(find(text="선택한 조 초기화"))
    tap(find(text="지우기"))
    assert first().get("checked") == "false"
    tap(find(text="마감"))
    tap(find(text="T2"))
    snapshot("android-ko-closing")
    print("Offline launch, check, area isolation, app restart, locale and reset passed")
except Exception:
    snapshot("android-failure")
    print(adb("logcat","-d","-b","crash","-t","70").decode())
    raise
finally:
    adb("shell","wm","density","reset")
    adb("shell","svc","wifi","enable")
    adb("shell","svc","data","enable")
