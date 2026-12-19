"""Smoke-test the real APK offline without sending any message or touching a user account."""
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=32)

def find(contains=None, **where):
    for _ in range(7):
        adb("shell","uiautomator","dump","/sdcard/screen.xml")
        xml = ET.fromstring(adb("exec-out","cat","/sdcard/screen.xml"))
        for node in xml.iter("node"):
            if contains and contains not in node.get("text", ""):
                continue
            if all(node.get(key) == value for key,value in where.items()):
                return node
        time.sleep(1)
    print("Foreground packages", {n.get("package") for n in xml.iter("node")})
    # Do not log a handover, an accessibility dump, or a secure dialog screenshot.
    for n in xml.iter("node"):
        if n.get("class") == "android.widget.EditText":
            print("Editor", {key:n.get(key) for key in ("focused","enabled","bounds")},
                  "length", len(n.get("text","")))
    raise AssertionError(where)

def first():
    return find(**{"class":"android.widget.CheckBox"})

def tap(node):
    x,y,end,bottom = map(int,re.findall(r"\d+",node.get("bounds")))
    adb("shell","input","tap",str((x+end)//2),str((y+bottom)//2))

def verify_note():
    find(text="4321", **{"class":"android.widget.EditText"})
    preview = find(contains="4321", **{"class":"android.widget.TextView"})
    assert preview.get("text", "").rstrip().endswith("4321"), "The preview must end with the typed note"
    find(text="4 / 300자")

def type_note():
    editor = {"class":"android.widget.EditText", "enabled":"true"}
    tap(find(**editor))
    # Wait for the dialog to own input focus and for the IME transition to settle
    # before sending device key events. Never type again on a failed assertion.
    find(focused="true", **editor)
    adb("shell","input","keyevent","KEYCODE_4","KEYCODE_3","KEYCODE_2","KEYCODE_1")
    find(text="4321", **editor)
    if re.search(rb"\bmInputShown=true\b", adb("shell","dumpsys","input_method")):
        adb("shell","input","keyevent","KEYCODE_BACK")
    verify_note()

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
    # Edit a synthetic note and check that preview and input agree. Never choose a recipient.
    type_note()
    # Density changes recreate the activity and must retain the in-memory editor.
    adb("shell","wm","density","350")
    time.sleep(2)
    verify_note()
    tap(find(text="취소"))
    tap(find(text="계속 작성"))
    verify_note()
    tap(find(text="취소"))
    tap(find(text="지우기"))
    adb("shell","wm","density","340")
    time.sleep(2)
    assert first().get("checked") == "true"
    tap(find(text="미들"))
    tap(find(text="오픈 근무 미확인 항목 3개 보기"))
    find(contains="이 기기에서 체크하지 않은 항목")
    tap(find(text="닫기"))
    tap(find(text="오픈"))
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
    # 1080px at 540dpi gives 320dp. Verify the compact picker without scaling screenshots.
    adb("shell","wm","density","540")
    time.sleep(2)
    tap(find(text="근무 구역 · T2 변경"))
    tap(find(text="탑승동"))
    find(text="근무 구역 · 탑승동 변경")
    find(text="근무조 · 마감 변경")
    print("Offline launch, check, area isolation, app restart, locale, handover, recreation, previous shift, reset, sources and small picker passed")
except Exception:
    snapshot("android-failure")
    print(adb("logcat","-d","-b","crash","-t","70").decode())
    raise
finally:
    adb("shell","wm","size","reset")
    adb("shell","wm","density","reset")
    adb("shell","svc","wifi","enable")
    adb("shell","svc","data","enable")
