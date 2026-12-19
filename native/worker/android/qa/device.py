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
    capture = adb("exec-out","screencap","-p")
    if name == "android-failure":
        Path(name+".png").write_bytes(capture)
        return
    subprocess.run(["java", "-Djava.awt.headless=true", str(Path(__file__).with_name("PlayScreenshot.java")), name+".png"],
                   input=capture, check=True, timeout=45)

properties = (Path(__file__).resolve().parents[1] / 'gradle.properties').read_text().splitlines()
package = next(line.split('=',1)[1] for line in properties if line.startswith("koretailApplicationId="))
def start():
    print(adb("shell","am","start","-W","-n",package+"/com.koretaildata.worker.BriefingActivity").decode())
    time.sleep(2)
    assert adb("shell","pidof",package).strip()

adb("install","-r","native/worker/android/app/build/outputs/apk/debug/app-debug.apk")
adb("shell","wm","dismiss-keyguard")
# Capture at 9:16 in the emulator, never crop or scale the UI.
adb("shell","wm","size","1080x1920")
adb("shell","wm","density","340")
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
    tap(find(text="인계 내용 공유"))
    find(text="인계 미리보기")
    find(text="공유창 열기")
    tap(find(text="취소"))
    assert first().get("checked") == "true"
    tap(find(text="선택한 조 초기화"))
    tap(find(text="취소"))
    assert first().get("checked") == "true"
    tap(find(text="선택한 조 초기화"))
    tap(find(text="지우기"))
    assert first().get("checked") == "false"
    tap(find(text="마감"))
    tap(find(text="T2"))
    find(text="T2 · 마감 · 확인 완료 0/4")
    snapshot("android-ko-closing")
    adb("shell","input","swipe","520","1500","520","430","400")
    time.sleep(1)
    tap(find(text="공항 자료 출처"))
    find(text="항공편 운항 정보")
    tap(find(text="닫기"))
    print("Offline launch, check, area isolation, app restart, locale, handover, reset and sources passed")
except Exception:
    snapshot("android-failure")
    print(adb("logcat","-d","-b","crash","-t","70").decode())
    raise
finally:
    adb("shell","wm","size","reset")
    adb("shell","wm","density","reset")
    adb("shell","svc","wifi","enable")
    adb("shell","svc","data","enable")
