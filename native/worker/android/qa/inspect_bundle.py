from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

bundle, manifest = map(Path, sys.argv[1:])
root = ET.parse(manifest).getroot()
ns = '{http://schemas.android.com/apk/res/android}'
properties = (Path(__file__).resolve().parents[1] / 'gradle.properties').read_text().splitlines()
settings = dict(row.split('=',1) for row in properties if row.startswith('koretail'))
assert root.attrib['package'] == settings['koretailApplicationId']
assert root.attrib[ns+'versionCode'] == settings['koretailVersionCode']
assert root.attrib[ns+'versionName'] == settings['koretailVersionName']
sdk = root.find('uses-sdk')
assert int(sdk.attrib[ns+'targetSdkVersion']) >= 36 and sdk.attrib[ns+'minSdkVersion'] == '26'
permissions = {e.attrib[ns+'name'] for e in root.findall('uses-permission')}
assert not permissions - {root.attrib['package']+'.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION', 'android.permission.ACCESS_NETWORK_STATE', 'android.permission.INTERNET'}
with zipfile.ZipFile(bundle) as archive:
    assert archive.testzip() is None
    files = archive.namelist()
    assert archive.read('base/assets/labels.json') == (Path(__file__).resolve().parents[3] / 'shift/labels.json').read_bytes()
    app = root.find('application')
    assert app.attrib[ns+'allowBackup'] == 'false' and app.attrib[ns+'usesCleartextTraffic'] == 'false'
    assert app.attrib.get(ns+'debuggable','false') == 'false'
    assert app.attrib[ns+'dataExtractionRules'] and app.attrib[ns+'localeConfig']
    assert not any(f.lower().endswith('.so') for f in files), 'Verify ELF and APK 16 KB alignment before release'
    assert not any(f.upper().startswith('META-INF/') and f.upper().endswith(('.RSA','.DSA','.EC','.SF')) for f in files)
    assert not any('worker-preview/' in name or 'airport-models/' in name or name.endswith(('.html','.js')) for name in files)
print('Unsigned candidate, no native libraries. Permissions:', sorted(permissions))
