"""Check the same localized resources used by SwiftUI and Android."""
import json
from pathlib import Path
import plistlib

root = Path(__file__).resolve().parent
labels = json.loads((root / 'shift/labels.json').read_text())
assert set(labels) == {'ko', 'en', 'zh', 'ja'}
keys = set('title place shift pier open mid close tasks done pending all share reset confirm cancel clear back note live brief home airport countries prep more privacy help browser noShare'.split())
for lang, data in labels.items():
    assert set(data) == keys, (lang, keys ^ set(data))
    assert all(isinstance(data[k],str) and data[k].strip() for k in keys - {'tasks'})
    assert len(data['tasks']) == 3
    for group in data['tasks']:
        assert len(set(group)) == len(group) == 4 and all(s.strip() for s in group)
manifest = plistlib.loads((root / 'iphone/PrivacyInfo.xcprivacy').read_bytes())
assert not manifest['NSPrivacyTracking']
assert any(x['NSPrivacyAccessedAPIType'] == 'NSPrivacyAccessedAPICategoryUserDefaults' and
           'CA92.1' in x['NSPrivacyAccessedAPITypeReasons'] for x in manifest['NSPrivacyAccessedAPITypes'])
print("Four shift translations and UserDefaults declaration passed")
