"""Read-only public prerequisite check. Never reads credentials or submits a build."""
import re
import sys
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parent
errors = []
project = (root/'iphone/Koretail.xcodeproj/project.pbxproj').read_text()
android = (root/'worker/android/gradle.properties').read_text()

for store, ids in [
    ('iOS', re.findall(r'PRODUCT_BUNDLE_IDENTIFIER = "([^"]+)"',project)),
    ('Android', re.findall(r'^koretailApplicationId=(\S+)$',android,re.M))
]:
    if len(set(ids)) != 1 or not re.fullmatch(r'[A-Za-z][\w-]*(?:\.[A-Za-z][\w-]*)+',ids[0]) or any(
        marker in ids[0].lower().split('.') for marker in ('test','candidate','example','privatecheck','debug')):
        errors.append(store+' · 정식 식별자와 콘솔 등록 확인 필요')
mailboxes = set()
for path in ['privacy','support']:
    url = 'https://koretaildata.com/'+path
    try:
        html = subprocess.check_output(
            ['curl','--max-time','15','-fsS',url],encoding='utf-8')
    except (subprocess.CalledProcessError, ValueError, OSError):
        errors.append(path+' · 공개 문서 조회 실패')
        continue
    if 'data-policy="published"' not in html or 'data-scope="web-iphone-android"' not in html:
        errors.append(path+' · 두 앱을 포함하는 승인된 개인정보처리방침 게시 필요')
    mail = re.search(r'href="mailto:([^"?\s]+@[^"?\s]+)"',html)
    if not mail or 'data-contact="available"' not in html:
        errors.append(path+' · 공개 문의처 확인 필요')
    else:
        mailboxes.add(mail[1])
if len(mailboxes) > 1:
    errors.append('두 문서에 서로 다른 문의처가 표시됨')
if errors:
    print('\n'.join('BLOCKED · '+s for s in errors))
    sys.exit(1)
print('공개 문서와 식별자 형식 확인 완료. 서명, 콘솔 등록, 정책 검토와 실기기 검증은 별도입니다.')
