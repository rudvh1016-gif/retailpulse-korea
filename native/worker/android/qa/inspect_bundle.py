from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

bundle, manifest = map(Path, sys.argv[1:])
root = ET.parse(manifest).getroot()
ns = '{http://schemas.android.com/apk/res/android}'
project = Path(__file__).resolve().parents[1]
properties = (project / 'gradle.properties').read_text().splitlines()
res = project / 'app/src/main/res'
def localized_strings(locale):
    file = res / ('values' if locale == 'ko' else 'values-'+locale) / 'strings.xml'
    strings = {e.attrib['name']: e.text for e in ET.parse(file).findall('string')
               if e.attrib.get('translatable') != 'false'}
    assert all(text and text.strip() for text in strings.values()), locale
    return strings.keys()

locales = {e.attrib[ns+'name'] for e in ET.parse(res/'xml/locale_config.xml').findall('locale')}
assert locales == {'ko','en','ja','zh'}
for locale in locales:
    assert localized_strings(locale) == localized_strings('ko'), locale
for rules in ('legacy_backup_rules','extraction_rules'):
    policy = ET.parse(res / 'xml' / (rules+'.xml')).getroot()
    if rules == 'extraction_rules':
        assert {e.tag for e in policy} == {'cloud-backup','device-transfer'}
    for target in ([policy] if rules == 'legacy_backup_rules' else list(policy)):
        assert target.find("exclude[@domain='sharedpref'][@path='.']") is not None, rules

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
    assert app.attrib[ns+'dataExtractionRules'] == '@xml/extraction_rules'
    assert app.get(ns+'fullBackupContent') == '@xml/legacy_backup_rules'
    assert app.attrib[ns+'localeConfig'] == '@xml/locale_config'
    public = {e.attrib[ns+'name'] for e in app if e.get(ns+'exported') == 'true' and not e.get(ns+'permission')}
    assert public == {'com.koretaildata.worker.BriefingActivity'}, public
    assert not any(f.lower().endswith('.so') for f in files), 'Verify ELF and APK 16 KB alignment before release'
    assert not any(f.upper().startswith('META-INF/') and f.upper().endswith(('.RSA','.DSA','.EC','.SF')) for f in files)
    assert not any('worker-preview/' in name or 'airport-models/' in name or name.endswith(('.html','.js')) for name in files)
print('Unsigned candidate, no native libraries. Permissions:', sorted(permissions))
