import test from 'node:test';
import assert from 'node:assert/strict';
import { extraRolePlan } from '../lib/d1-additional-policy';
import { readFileSync } from 'node:fs';
const pin='a'.repeat(64);
const ref=(name:string)=>'rudvh1016-gif/retailpulse-korea/.github/workflows/'+name+'.yml@refs/heads/main';
const env:NodeJS.ProcessEnv={NODE_ENV:'test',GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_WORKFLOW_REF:ref('distribute-history'),GITHUB_RUN_ATTEMPT:'1',HISTORY_OPERATION:'preview-extra'};
test('discovery is read-only and activation requires an independent approved pin on main',()=>{
 assert.equal(extraRolePlan(env,false)?.apply,false);
 const manual={...env,HISTORY_OPERATION:'copy-extra'};
 assert.throws(()=>extraRolePlan(manual,false));
 const approved={...manual,RPK_D1_EXTRA_PIN:pin};
 assert.deepEqual(extraRolePlan(approved,false),{manual:true,apply:true,approvedPin:pin});
 for(const key of ['GITHUB_REF','GITHUB_EVENT_NAME','GITHUB_WORKFLOW_REF','GITHUB_RUN_ATTEMPT','RPK_D1_EXTRA_PIN'])
   assert.throws(()=>extraRolePlan({...approved,[key]:'invalid'},false));
 assert.throws(()=>extraRolePlan(approved,true));
});
test('manual approval never enables scheduled writes, isolated weather and inspection modes stay isolated',()=>{
 const daily={...env,HISTORY_OPERATION:'distribute',GITHUB_WORKFLOW_REF:ref('collect-realtime'),RPK_D1_EXTRA_PIN:pin};
 assert.equal(extraRolePlan(daily,true),null);
 const enabled={...daily,RPK_D1_EXTRA_ENABLED:'true'};
 assert.deepEqual(extraRolePlan(enabled,true),{manual:false,apply:true,approvedPin:pin});
 for(const operation of ['retire-weather','inspect','distribute'])assert.equal(extraRolePlan({...enabled,HISTORY_OPERATION:operation},false),null);
 assert.throws(()=>extraRolePlan({...enabled,RPK_D1_EXTRA_PIN:''},true));
});
test('extra operation does not inherit a weather or archive write path',()=>{
 const script=readFileSync('scripts/distribute-history.ts','utf8');
 assert.match(script,/if \(extra\?\.manual\) \{ await applyExtra\(\); return; \}/);
 assert.match(script,/HISTORY_ADDITIONAL_INCOMPLETE/);
 assert.match(script,/grant\.remainingBytes-=extraUsage\.reservedBytes/);
 assert.match(script,/additionalWrites \+ archives\.reduce/);
});
