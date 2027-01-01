import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync,readFileSync,readdirSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SqliteD1 } from './helpers/operational-sqlite.mjs';
import { OperationalMemory,safeOperationalEvidence,AUTOMATIC_POLICY_CHANGE_ALLOWED } from '../lib/operational-memory.ts';
import { decideRecovery } from '../lib/recovery-orchestration.ts';
import { executeControlledRecovery,recoveryActivation,CENTRAL_RECOVERY_EXECUTION_ENABLED } from '../lib/operational-recovery-runner.ts';
import { resolveCentralRecoveryActivation } from '../lib/central-recovery-gate.ts';
import { scoreRecoveryAttempts,evaluateShadowPolicy,regressionCandidates,observedUsage } from '../lib/recovery-scorecard.ts';
import { observedContract,measureSource,matchPublicEvidence,matchPublicBundle,verifyPublicMeasurement,sourceObservation,sourceIdsForRun } from '../lib/operational-evidence.ts';
import { evaluateSource } from '../lib/source-lifecycle.ts';
import { summarizeTodayPassengerForecast } from '../lib/airport-today-summary.ts';
import { sha256 } from '../lib/hash.ts';
import { POPULATION_MODEL } from '../lib/population-predictions.ts';
import { CloudflareD1RestDatabase } from '../lib/d1-rest.ts';
import { unstable_splitSqlQuery } from 'wrangler';
import { saveMeasurement,recordExistingCompletion } from '../lib/operational-bookkeeping.ts';
import { readForecastEvidence } from '../lib/operational-forecast-evidence.ts';
import { scanForRuntimeLlm } from '../lib/runtime-llm-scan.ts';
import { walkLifecycle } from '../lib/operational-states.ts';
import { readWorkflowFacts } from '../lib/scheduler-truth.ts';

const at='2026-09-13T06:00:00.000Z';
const later='2026-09-13T06:01:00.000Z';
const parts={sourceId:'KMA_VILAGE_FCST',failureClass:'STALE',contractVersion:'weather-v1',logicalJob:'collect-weather.yml'};
/**
 * The closed-loop tests below exercise what happens AFTER admission, so they
 * need the execution gate open. Production cannot reach this state: the
 * compiled constant is false and only an owner-approved pull request changes
 * it. Constructing the open gate explicitly here — rather than letting the
 * tests inherit whatever the environment says — is what makes these the only
 * scenarios in the suite where a provider executor is allowed to run at all.
 * tests/operational-phase3.test.mjs asserts that no file outside tests/ ever
 * passes an `activation`.
 */
const OPEN_GATE=resolveCentralRecoveryActivation({compiledEnabled:true,runtimeEnabled:true,ownerApproved:true,
  nowIso:'2026-10-01T00:00:00Z',trialEndExclusiveIso:'2026-09-27T00:00:00+09:00'});
const failure=(runId='run1',overrides={})=>({parts,kind:'FAILURE',runId,at,evidence:'current issuance absent',...overrides});
const request=(runId='run1',overrides={})=>({parts,targetDate:'2026-09-13',scheduledSlot:'14:00',operation:'REQUEST_ONLY_MISSING_COVERAGE',runId,at,...overrides});
const verified={dataValid:true,storageValid:true,publicValid:true};
const setup=()=>{const db=new SqliteD1();return {db,memory:new OperationalMemory(db)};};

test('post-deployment measurement resolves a stored incident without treating its evidence as identity',async(context)=>{
 const {db,memory}=setup();context.after(()=>db.raw.close());
 await memory.recordEvent(failure());
 const measurement={sourceId:parts.sourceId,contractVersion:parts.contractVersion,observedAt:later,
  run:{status:'SUCCESS'},health:null,runId:'recovered-run',storedRows:3,storageReadFailed:false,
  coverage:'COMPLETE',failureClass:null,detail:'all three layers verified',sample:[],...verified};
 const metrics={providerRequests:null,rowsRead:null,rowsWritten:null};
 await saveMeasurement(memory,{...measurement,observedAt:at,publicValid:null},'pending-run',metrics,'MANUAL_INSPECTION');
 assert.equal((await memory.incidents())[0].currentState,'OPEN','unconfirmed publication must not resolve an incident');
 await saveMeasurement(memory,measurement,'recovered-run',metrics,'MANUAL_INSPECTION');
 await saveMeasurement(memory,measurement,'recovered-run',metrics,'MANUAL_INSPECTION');
 const [incident]=await memory.incidents();
 assert.equal(incident.currentState,'RESOLVED');
 assert.equal(incident.occurrenceCount,1);
 assert.equal(incident.lastGoodAt,later);
 assert.equal(db.raw.prepare('SELECT last_good_at FROM operational_source_state').get().last_good_at,later);
 assert.equal(db.raw.prepare("SELECT COUNT(*) n FROM operational_incident_events WHERE kind='HEALTHY'").get().n,1);
});

test('first occurrence persists exactly one incident',async()=>{const {memory}=setup();await memory.recordEvent(failure());assert.equal((await memory.incidents())[0].occurrenceCount,1);});
test('same fingerprint increments while duplicate event does not',async()=>{const {memory}=setup();await memory.recordEvent(failure());await memory.recordEvent(failure());await memory.recordEvent(failure('run2'));assert.equal((await memory.incidents())[0].occurrenceCount,2);});
test('real child process restart preserves incidence, attempt result and daily budget',()=>{
  const dir=mkdtempSync(join(tmpdir(),'koretail-memory-')),path=join(dir,'ledger.sqlite');
  try {
    const initial=new SqliteD1(path);initial.raw.close();
    const shared=`import {SqliteD1} from './tests/helpers/operational-sqlite.mjs'; import {OperationalMemory} from './lib/operational-memory.ts';
      const db=new SqliteD1(${JSON.stringify(path)},false),m=new OperationalMemory(db);`;
    const run1=spawnSync(process.execPath,['--experimental-sqlite','--import','tsx','--input-type=module','-e',shared+
      `await m.recordEvent(${JSON.stringify(failure())});const a=await m.admit(${JSON.stringify(request())});await m.finish(a.attemptId,${JSON.stringify(later)},${JSON.stringify(verified)},{providerRequests:1});db.raw.close();`],{encoding:'utf8'});
    assert.equal(run1.status,0,run1.stderr);
    const run2=spawnSync(process.execPath,['--experimental-sqlite','--import','tsx','--input-type=module','-e',shared+
      `await m.recordEvent(${JSON.stringify(failure('run2',{at:later}))});const rows=await m.incidents();const attempts=await m.attempts('KMA_VILAGE_FCST','2026-09-13');console.log(JSON.stringify({count:rows[0].occurrenceCount,verified:attempts[0].verified,attempts:attempts.length}));db.raw.close();`],{encoding:'utf8'});
    assert.equal(run2.status,0,run2.stderr);assert.deepEqual(JSON.parse(run2.stdout),{count:2,verified:true,attempts:1});
  } finally {rmSync(dir,{recursive:true,force:true});}
});
test('resolved incident reopens without resetting lifetime recurrence or firstSeen',async()=>{const {memory}=setup();await memory.recordEvent(failure());await memory.recordEvent({parts,kind:'HEALTHY',runId:'ok',at:later,evidence:'three layers matched',verification:verified});await memory.recordEvent(failure('run3',{at:'2026-09-13T07:00:00Z'}));const [row]=await memory.incidents();assert.equal(row.currentState,'OPEN');assert.equal(row.firstSeen,at);assert.equal(row.occurrenceCount,2);assert.equal(row.lastGoodAt,later);});
test('contract changes remain different incidents',async()=>{const {memory}=setup();await memory.recordEvent(failure());await memory.recordEvent(failure('run2',{parts:{...parts,contractVersion:'weather-v2'}}));assert.equal((await memory.incidents()).length,2);});
test('unverified recovery cannot resolve or earn lastGood',async()=>{const {memory}=setup();await memory.recordEvent(failure());await memory.recordEvent({parts,kind:'RECOVERY_RESULT',runId:'r',at:later,evidence:'exit zero',verification:{...verified,publicValid:null}});const [row]=await memory.incidents();assert.equal(row.currentState,'DEGRADED');assert.equal(row.lastGoodAt,null);await assert.rejects(memory.recordEvent({parts,kind:'HEALTHY',runId:'bad',at:later,evidence:'unproven'}));});
for(const [name,verification,state] of [
  ['failed storage',{...verified,storageValid:false},'RECOVERY_FAILED'],
  ['failed publication',{...verified,publicValid:false},'RECOVERY_FAILED'],
  ['unknown publication',{...verified,publicValid:null},'RECOVERY_PENDING'],
])test(`durable closed loop: ${name}`,async()=>{const {memory}=setup();await memory.recordEvent(failure());const result=await executeControlledRecovery(memory,request(),{now:()=>later,execute:async()=>({source:'weather_recovery',status:'SUCCESS',records:0,providerRequests:0}),verify:async()=>verification},{activation:OPEN_GATE});assert.equal(result.stage,state);const [attempt]=await memory.attempts(parts.sourceId,'2026-09-13');assert.equal(attempt.outcome,state);assert.equal(attempt.verified,false);assert.notEqual((await memory.incidents())[0].currentState,'RESOLVED');});
test('duplicate execution blocked and provider called once',async()=>{const {memory}=setup();await memory.recordEvent(failure());let calls=0;const executor={execute:async()=>{calls++;return {status:'SUCCESS',source:'weather',records:3};},verify:async()=>verified,now:()=>later};await executeControlledRecovery(memory,request(),executor,{activation:OPEN_GATE});await executeControlledRecovery(memory,request('again'),executor,{activation:OPEN_GATE});assert.equal(calls,1);});
test('stale lock never automatically releases',async()=>{const {memory}=setup();await memory.recordEvent(failure());assert.equal((await memory.admit(request())).admitted,true);assert.equal((await memory.admit(request('next',{at:'2026-10-20T06:00:00Z'}))).admitted,false);});
test('concurrent clients cannot admit different slots for same source/job',async()=>{const {db,memory}=setup();const other=new OperationalMemory(db);const results=await Promise.all([memory.admit(request('a')),other.admit(request('b',{scheduledSlot:'15:00'}))]);assert.equal(results.filter(row=>row.admitted).length,1);});
test('persistent budget survives fresh store instances, different slots and changed contract',async()=>{const {db,memory}=setup();await memory.recordEvent(failure());for(let i=0;i<3;i++){const m=new OperationalMemory(db),a=await m.admit(request(`r${i}`,{scheduledSlot:String(i)}));assert.equal(a.admitted,true);await m.finish(a.attemptId,later,{...verified,dataValid:false});}const result=await new OperationalMemory(db).admit(request('four',{scheduledSlot:'4',parts:{...parts,contractVersion:'weather-v2'}}));assert.equal(result.admitted,false);assert.equal(result.state,'HUMAN_REVIEW_REQUIRED');});
test('unknown structural failures have no automatic recovery',()=>{for(const state of ['UNKNOWN','INVALID_PAYLOAD','PERSISTENCE_FAILED','PUBLICATION_MISMATCH','HUMAN_REVIEW_REQUIRED'])assert.equal(decideRecovery(state,0).approved,false);});
test('runtime scan catches Groq too, and shipped source remains scan-gated',()=>{assert.deepEqual(scanForRuntimeLlm([{path:'lib/bad.ts',content:'fetch("https://api.groq.com")'}],['groq-sdk']).offendingDependencies,['groq-sdk']);});
test('empty evidence never healthy',()=>assert.equal(walkLifecycle([]).state,'UNKNOWN'));
test('evidence is bounded and strips credential assignments/URLs',()=>{const safe=safeOperationalEvidence('token=abc123 password=secret https://provider.invalid/key/'+ 'x'.repeat(1000));assert.ok(safe.length<=500);assert.doesNotMatch(safe,/abc123|password=secret|provider.invalid|x{40}/);});
test('migration reapplication preserves old and new rows',async()=>{const {db,memory}=setup();await memory.recordEvent(failure());db.raw.exec(readFileSync('drizzle/0020_operational_memory.sql','utf8'));assert.equal((await memory.incidents())[0].occurrenceCount,1);});
test('actual Wrangler statement splitter preserves the entire trigger and migration marker',async()=>{
 const db=new SqliteD1(':memory:',false);db.raw.exec('CREATE TABLE d1_migrations(name TEXT)');
 const sql=readFileSync('drizzle/0020_operational_memory.sql','utf8')+"\nINSERT INTO d1_migrations(name) VALUES('0020_operational_memory.sql');";
 for(const statement of unstable_splitSqlQuery(sql))db.raw.exec(statement);
 const memory=new OperationalMemory(db);assert.equal(await memory.available(),true);
 await memory.recordEvent(failure());await memory.recordEvent(failure('second'));assert.equal((await memory.incidents())[0].occurrenceCount,2);
 assert.equal(db.raw.prepare('SELECT COUNT(*) n FROM d1_migrations').get().n,1);
});
test('partial schema without event trigger stays dormant',async()=>{const {db,memory}=setup();db.raw.exec('DROP TRIGGER operational_event_fold');assert.equal(await memory.available(),false);});
test('SQL constraint refuses verified recovery with an UNKNOWN layer',async()=>{const {db,memory}=setup();const a=await memory.admit(request());assert.throws(()=>db.raw.prepare("UPDATE operational_recovery_attempts SET verified=1,outcome='RECOVERED',data_valid=1,storage_valid=1,public_valid=NULL WHERE attempt_id=?").run(a.attemptId),/CHECK/);});
test('ledger serializes without losing historical recurrence',async()=>{const {memory}=setup();await memory.recordEvent(failure());const rows=await memory.incidents();assert.deepEqual(JSON.parse(JSON.stringify(rows)),rows);});
test('regression candidates and improvement order deterministic',async()=>{const {memory}=setup();for(let i=0;i<4;i++)await memory.recordEvent(failure('r'+i));const rows=await memory.incidents();assert.deepEqual(regressionCandidates(rows),regressionCandidates([...rows].reverse()));assert.equal(regressionCandidates(rows)[0].automaticCodeChangeAllowed,false);});
const scope={sourceId:parts.sourceId,failureClass:parts.failureClass,contractVersion:parts.contractVersion,logicalJob:parts.logicalJob};
function attempt(action,i,changes={}){return {...scope,operation:action,attemptId:action+i,executionId:action+i,targetDate:`2026-09-${String(10+i%3).padStart(2,'0')}`,startedAt:`2026-09-13T${String(i).padStart(2,'0')}:00:00Z`,completedAt:later,verified:true,outcome:'RECOVERED',dataValid:true,storageValid:true,publicValid:true,providerRequests:2,durationMs:1000,escalationRequired:false,...changes};}
test('shadow sample minimum: too few or unknown facts means insufficient evidence',()=>{const rows=[attempt('A',1)];assert.equal(evaluateShadowPolicy(rows,scope,'A','REQUEST_ONLY_MISSING_COVERAGE').state,'INSUFFICIENT_EVIDENCE');});
test('shadow non-worse cheaper policy is review-only, never auto-promoted',()=>{const rows=Array.from({length:10},(_,i)=>[attempt('REDISPATCH_SAME_WORKFLOW',i),attempt('REQUEST_ONLY_MISSING_COVERAGE',i,{providerRequests:1})]).flat();const result=evaluateShadowPolicy(rows,scope,'REDISPATCH_SAME_WORKFLOW','REQUEST_ONLY_MISSING_COVERAGE');assert.equal(result.state,'READY_FOR_OWNER_REVIEW');assert.equal(result.automaticPolicyChangeAllowed,false);assert.equal(AUTOMATIC_POLICY_CHANGE_ALLOWED,false);assert.deepEqual(scoreRecoveryAttempts(rows),scoreRecoveryAttempts([...rows].reverse()));});
test('shadow rejects higher failure or request cost',()=>{const rows=Array.from({length:10},(_,i)=>[attempt('REDISPATCH_SAME_WORKFLOW',i),attempt('REQUEST_ONLY_MISSING_COVERAGE',i,{providerRequests:3})]).flat();assert.equal(evaluateShadowPolicy(rows,scope,'REDISPATCH_SAME_WORKFLOW','REQUEST_ONLY_MISSING_COVERAGE').state,'REJECT_CANDIDATE');});
test('A1 review never opens the legacy generic provider helper during or after trial',()=>{assert.equal(CENTRAL_RECOVERY_EXECUTION_ENABLED,true);assert.equal(recoveryActivation(at).allowed,false);assert.equal(recoveryActivation('2026-10-01T00:00:00Z').allowed,false);});

// Compare protected bytes after reversing only these exact approved navigation
// expressions and their canonical-contract comment. Every other byte is locked.
const approvedCanonicalPatches={
  // Owner-requested terminal and section labels; all other bytes remain locked.
  "app/airport-view.tsx": [
    [
      `      <p className="airport-menu-label" id="airport-terminal-label">{localText(lang,{ko:'터미널 선택',en:'Choose terminal',zh:'选择航站楼',ja:'ターミナルを選択'})}</p>\n      <div id="airport-data-flow" className="terminal-selector" role="tablist" aria-labelledby="airport-terminal-label">`,
      `      <div id="airport-data-flow" className="terminal-selector" role="tablist" aria-label="Terminal">`
    ],
    [
      `      {!concourse&&<p className="airport-menu-label airport-section-label">{localText(lang,{ko:'공항 정보 선택',en:'Choose airport information',zh:'选择机场信息',ja:'空港情報を選択'})}</p>}\n`,
      ``
    ]
  ],
  "app/retailpulse-app.tsx": [
    [
      '    if (/^\\/(?:ko|en|zh|ja)(?:\\/|$)/.test(window.location.pathname)) {\n      const path=window.location.pathname.replace(/^\\/(?:ko|en|zh|ja)(?=\\/|$)/,`/${next}`);\n      window.history.pushState({}, "", path+window.location.search+window.location.hash);\n    } else if (homeVisible) window.history.pushState({}, "", `/${next}${window.location.search}`);',
      '    if (homeVisible) window.history.pushState({}, "", `/${next}${window.location.search}`);'
    ],
    [
      "AirportGlance = LazyAirportGlance, AirportPreparation = LazyAirportPreparation, IndustryGuide",
      "AirportGlance = LazyAirportGlance, IndustryGuide"
    ],
    [
      "  AirportGlance?: ComponentType<ComponentProps<typeof AirportGlanceComponent>>;\n  AirportPreparation?: ComponentType<{lang:Lang}>;",
      "  AirportGlance?: ComponentType<ComponentProps<typeof AirportGlanceComponent>>;"
    ],
    [
      "const LazyAirportPreparation=dynamic(",
      "const AirportPreparation=dynamic("
    ],
    [
      "  if (view === \"airport-glance\") return base;\n",
      ""
    ],
    [
      "(nextView === 'airport' || nextView === 'airport-glance') && nextTerminal !== 'all'",
      "nextView === 'airport' && nextTerminal !== 'all'"
    ],
    [
      "(next==='airport'||next==='airport-glance')&&terminal!=='all'",
      "next==='airport'&&terminal!=='all'"
    ],
    [
      "href={navigationHref(item)} className=",
      "href={routeFor(lang, item, selected)} className="
    ]
  ],
  "app/seo-config.ts": [
    [
      " * sitemap. Home navigation also uses the locale root; the alias remains\n * accessible with the same canonical and without an added redirect.",
      " * sitemap. The menu still links to it; only the search signals change."
    ]
  ],
  "app/[locale]/[slug]/page.tsx": [
    [
      "AirportGlance={slug === \"airport-glance\" ? AirportGlancePreview : undefined} AirportPreparation={slug === \"airport-prepare\" ? AirportPreparation : undefined}",
      "AirportGlance={slug === \"airport-glance\" ? AirportGlancePreview : undefined}"
    ],
    [
      "import {AirportFocusGlance as AirportGlancePreview,AirportPreparation} from \"../../airport-focus-production\";",
      "import {AirportFocusGlance as AirportGlancePreview} from \"../../airport-focus-production\";"
    ]
  ]
};
// Owner removed this duplicate queue observation only from the airport detail summary.
// Reverse exactly this single prop before checking the unchanged protected-file hash.
approvedCanonicalPatches["app/airport-live-signals.tsx"] = [[
  '<AirportAtAGlance summary={summary} lang={lang} terminal={terminal} showCrowding={false} flow={',
  '<AirportAtAGlance summary={summary} lang={lang} terminal={terminal} flow={'
]];
// Exact owner-requested Chinese presentation exceptions; all other bytes stay locked.
approvedCanonicalPatches["app/live-signals.tsx"]=JSON.parse(readFileSync("tests/fixtures/chinese-live-signals-approved-patches.json","utf8"));
// Owner-requested Chinese parity for the airport guide/About/More only. Reverse
// these exact reviewed hunks before checking the unchanged canonical hashes.
for(const [file,patches] of Object.entries(JSON.parse(readFileSync("tests/fixtures/chinese-guide-parity-approved-patches.json","utf8")))){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// The Chinese chart document needs the existing strict same-origin policy on
// only its exact asset paths. Keep the canonical bytes/hash otherwise intact.
for(const [file,patches] of Object.entries(JSON.parse(readFileSync("tests/fixtures/chinese-frame-headers-approved-patches.json","utf8")))){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner explicitly approved the six reviewed date-range/English UI files and
// two SEO description edits. Reverse exact unique hunks; retain hashes/crons.
for(const [file,patches] of Object.entries(JSON.parse(readFileSync('tests/fixtures/ui-localization-20261031-approved-patches.json','utf8')))){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner approved only these exact shopping entry and static-report header edits.
for(const [file,patches] of Object.entries(JSON.parse(readFileSync('tests/fixtures/shopping-briefing-approved-patches.json','utf8')))){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner explicitly approved only these five mobile display expressions.
// Keep the protected file fixed, the five-entry bound and all canonical hashes.
const mobileDisplayPatches=JSON.parse(readFileSync('tests/fixtures/mobile-airport-ui-20261101-approved-patches.json','utf8'));
assert.equal(mobileDisplayPatches.length,5);
approvedCanonicalPatches['app/live-signals.tsx']=[...mobileDisplayPatches,...(approvedCanonicalPatches['app/live-signals.tsx']??[])];
// Owner requested the airport day-selector redesign. Reverse only these five
// accessibility attributes/hook edits; every date calculation and original hash stays locked.
const airportDayRailPatches=JSON.parse(readFileSync('tests/fixtures/airport-day-rail-20261104-approved-patches.json','utf8'));
assert.equal(airportDayRailPatches.length,5);
approvedCanonicalPatches['app/live-signals.tsx']=[...airportDayRailPatches,...(approvedCanonicalPatches['app/live-signals.tsx']??[])];
// Owner-requested A4 freshness/failure accuracy: only three observer-projection hunks.
// Keep the API key fixed and restore the unchanged canonical bytes/hash; no SQL/auth/schedule edits.
const checkpointObservationPatches=JSON.parse(readFileSync('tests/fixtures/checkpoint-observation-20261101-approved-patches.json','utf8'));
assert.equal(checkpointObservationPatches.length,3);
approvedCanonicalPatches['app/api/live/summary/route.ts']=[...checkpointObservationPatches,...(approvedCanonicalPatches['app/api/live/summary/route.ts']??[])];
// Owner-requested menu glyph consistency: one exact font cache-key substitution only.
// Restore the existing canonical CSS bytes; retain every other style and protected hash.
const menuFontCachePatches=JSON.parse(readFileSync('tests/fixtures/menu-font-cache-20261101-approved-patches.json','utf8'));
assert.equal(menuFontCachePatches.length,1);
approvedCanonicalPatches['app/globals.css']=[...menuFontCachePatches,...(approvedCanonicalPatches['app/globals.css']??[])];
// Owner approved the shift briefing, airport-first store context, unselected
// industry and query-preserving navigation, plus the 320px brand wrapping fix.
// Reverse only the exact final hunks back to origin/main ed58e619 before applying
// older exceptions; retain all hashes and bound the CSS exception to one hunk.
const shiftBriefingPatches=JSON.parse(readFileSync('tests/fixtures/shift-briefing-20261102-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(shiftBriefingPatches),['app/airport-view.tsx','app/retailpulse-app.tsx','app/globals.css']);
assert.equal(shiftBriefingPatches['app/airport-view.tsx'].length,1);
assert.equal(shiftBriefingPatches['app/retailpulse-app.tsx'].length,20);
assert.equal(shiftBriefingPatches['app/globals.css'].length,1);
for(const [file,patches] of Object.entries(shiftBriefingPatches)){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner-approved More sharing: reverse only the lazy import and top-of-More
// insertion. Every other protected shell byte and canonical hash stays fixed.
const moreSharePatches=JSON.parse(readFileSync('tests/fixtures/more-site-share-approved-patches.json','utf8'));
assert.equal(moreSharePatches.length,2);
approvedCanonicalPatches['app/retailpulse-app.tsx']=[...moreSharePatches,...(approvedCanonicalPatches['app/retailpulse-app.tsx']??[])];
// Owner-approved checkpoint recovery changes only the summary reader. Reverse
// its five exact hunks while retaining the existing protected hashes and crons.
const checkpointRefreshPatches=JSON.parse(readFileSync('tests/fixtures/checkpoint-refresh-20261104-approved-patches.json','utf8'));
assert.equal(checkpointRefreshPatches.length,5);
approvedCanonicalPatches['app/live-summary.tsx']=[...checkpointRefreshPatches,...(approvedCanonicalPatches['app/live-summary.tsx']??[])];
// Owner-requested first-screen performance: only the preparation import target
// moves. Reverse that exact substitution; preserve all protected UI hashes.
approvedCanonicalPatches['app/retailpulse-app.tsx']=[[
 "const LazyAirportPreparation=dynamic(()=>import('./airport-preparation-production').then(module=>module.AirportPreparation));",
 "const LazyAirportPreparation=dynamic(()=>import('./airport-focus-production').then(module=>module.AirportPreparation));",
],...(approvedCanonicalPatches['app/retailpulse-app.tsx']??[])];
approvedCanonicalPatches['app/[locale]/[slug]/page.tsx']=[[
 'import {AirportFocusGlance as AirportGlancePreview} from "../../airport-focus-production";\nimport {AirportPreparation} from "../../airport-preparation-production";',
 'import {AirportFocusGlance as AirportGlancePreview,AirportPreparation} from "../../airport-focus-production";',
],...(approvedCanonicalPatches['app/[locale]/[slug]/page.tsx']??[])];
// Requested shopping-report discovery: reverse only the two sitemap hunks.
// The original protected hash and all scheduling/UI locks remain unchanged.
approvedCanonicalPatches['app/sitemap.ts']=[
 ['  return [...seoLocales.flatMap((locale) => [','  return seoLocales.flatMap((locale) => ['],
 ['  ]),\n    // This static report exists only in Korean. Do not invent translations or lastmod.\n    { url: `${siteOrigin}/shopping-report/` },\n  ];','  ]);'],
 ...(approvedCanonicalPatches['app/sitemap.ts']??[]),
];
// Owner-approved terminal v2: reverse only the selector extraction and the
// terminal history-state fix exposed by its Back/Forward acceptance test.
// All original protected hashes, source behavior and scheduler locks remain.
const terminalRefinementPatches=JSON.parse(readFileSync('tests/fixtures/terminal-refinement-20261110-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(terminalRefinementPatches),['app/airport-view.tsx','app/retailpulse-app.tsx']);
assert.equal(terminalRefinementPatches['app/airport-view.tsx'].length,2);
assert.equal(terminalRefinementPatches['app/retailpulse-app.tsx'].length,5);
for(const [file,patches] of Object.entries(terminalRefinementPatches)){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner-authorized Seoul retirement: reverse only exact reviewed changes, retain all hashes.
const airportOnlyPatches=JSON.parse(readFileSync('tests/fixtures/airport-only-20261117-approved-patches.json','utf8'));
const airportOnlyFiles=["app/[locale]/[slug]/page.tsx", "app/[locale]/tourism-desk/[area]/page.tsx", "app/[locale]/tourism-desk/page.tsx", "app/api/health/route.ts", "app/api/live/events/route.ts", "app/api/live/predictions/route.ts", "app/api/live/summary/route.ts", "app/not-found.tsx", "app/retailpulse-app.tsx", "app/seo-config.ts", "app/site-usage-guide.tsx", "app/sitemap.ts"];
assert.deepEqual(Object.keys(airportOnlyPatches),airportOnlyFiles);
for(const [file,patches] of Object.entries(airportOnlyPatches))approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
// Apply the congestion endpoint reversal before earlier route reversals.
const a4RoutePatches=JSON.parse(readFileSync('tests/fixtures/a4-overflow-20261119-shadow-patches.json','utf8'));
assert.deepEqual(Object.keys(a4RoutePatches),['app/api/airport/facility-operations/route.ts','app/api/live/summary/route.ts']);
for(const [file,patches] of Object.entries(a4RoutePatches))approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
// Reverse the exact reviewed travel SSR and SEO edits before the earlier canonical patches.
const travelSsrPatches=JSON.parse(readFileSync('tests/fixtures/airport-travel-ssr-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(travelSsrPatches),['app/[locale]/[slug]/page.tsx','app/[locale]/page.tsx','app/retailpulse-app.tsx','app/seo-config.ts','app/sitemap.ts']);
for(const [file,patches] of Object.entries(travelSsrPatches))approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
// Preserve the original production, staging, and scheduler contract hashes.
approvedCanonicalPatches['wrangler.production.jsonc']=[[`,\n        {
          "binding": "A4_OVERFLOW_DB",
          "database_name": "retailpulse-korea-production-overflow",
          "database_id": "42373a40-b6a1-45b5-9d0e-c100b4867663",
          "migrations_dir": "db/a4-overflow-migrations"
        }`,''],[',\n        "RPK_A4_OVERFLOW_READS": "true"','']];
// Match the complete privacy block exactly. Keep every other byte under the existing lock.
approvedCanonicalPatches['wrangler.production.jsonc'].unshift([
 `  "observability": {
    "enabled": true,
    "redact_query_string": true,
    "logs": {
      "enabled": true,
      "invocation_logs": false
    },
    "traces": {
      "enabled": false
    }
  }`, '  "observability": { "enabled": true }'
]);
// The wait-alert SQLite binding is isolated from D1. Keep every other configuration byte locked.
approvedCanonicalPatches['wrangler.production.jsonc'].unshift([`      "durable_objects": { "bindings": [{ "name": "WAIT_ALERTS", "class_name": "WaitAlerts" }] },
      "migrations": [{ "tag": "wait-alerts-v1", "new_sqlite_classes": ["WaitAlerts"] }],
`, '']);
// Owner approved the Korean holiday provider replacement and deploy (2026-12-09 KST).
// Reverse only the exact approved holiday edits; all unrelated bytes stay locked.
const krHolidayPatches=JSON.parse(readFileSync('tests/fixtures/kr-official-holiday-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(krHolidayPatches),["app/api/live/summary/route.ts","app/api/health/route.ts","app/live-signals.tsx","app/operational-context.tsx","app/source-status.tsx"]);
for(const [file,patches] of Object.entries(krHolidayPatches)){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Owner-requested Kori brand update. Undo only the exact metadata, header and CSS
// import changes, then apply all older canonical comparisons unchanged.
const koriPatches=JSON.parse(readFileSync('tests/fixtures/kori-20261213-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(koriPatches),['app/layout.tsx','app/seo-config.ts','app/retailpulse-app.tsx']);
for(const [file,patches] of Object.entries(koriPatches)){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// Pin the Korean same-day wait links separately from the existing detail view.
approvedCanonicalPatches['app/airport-live-signals.tsx'].unshift(
 [`import {AirportWaitSnapshot} from "./airport-wait-snapshot";\n`, ''],
 [`    {lang==='ko' && summary.dayRelation==="TODAY" && <AirportWaitSnapshot rows={airport.congestion??[]} terminal={terminal} now={presentationNow}/>}\n`, ''],
);
// Restore just the four approved header, date and layout edits before all earlier UI locks.
const continuity=JSON.parse(readFileSync('tests/fixtures/airport-continuity-patches.json','utf8'));
assert.deepEqual(Object.keys(continuity),['app/airport-view.tsx','app/layout.tsx','app/live-signals.tsx','app/retailpulse-app.tsx']);
for(const [file,patches] of Object.entries(continuity)){
 approvedCanonicalPatches[file]=[...patches,...(approvedCanonicalPatches[file]??[])];
}
// The Korean total is already the headline. Keep the two separate operands below.
approvedCanonicalPatches['app/live-signals.tsx'].unshift([
 'lang!=="ko"&&row("=", passengerCopy[isToday ?', 'row("=", passengerCopy[isToday ?'
]);
// Pin the exact service pictograms while retaining the original menu and routing locks.
approvedCanonicalPatches['app/airport-view.tsx'].unshift(
 ['import {NavigationIcon} from "./navigation-icon";\n',''],
 [`          {lang==='ko'&&<NavigationIcon name={item==='stores'?'business':item}/>}\n`,''],
);
approvedCanonicalPatches['app/retailpulse-app.tsx'].unshift(
 // The same directory now serves all four locales.
 [`<ServiceDirectory lang={lang} href={navigationHref} label={navLabel}/>`,`{lang==='ko'&&<ServiceDirectory href={navigationHref}/>}`],
 [`{lang==='ko'&&<NavigationIcon name="notice"/>}`,''],
 [`{lang==='ko'&&<NavigationIcon name="about"/>}`,''],
 [`{lang==='ko'&&<NavigationIcon name={item==='airport-countries'?'where-to':item==='airport-prepare'?'today':item}/>}`,''],
);
// The flight totals remain visible while the same breakdown opens on demand.
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
 ["<details className=\"current-brief flight-summary\" open={lang!==\"ko\"}>\n      <summary><strong><span className=\"flight-summary-heading\">", "<div className=\"current-brief flight-summary\">\n      <strong><span className=\"flight-summary-heading\">"],
 ["</span></strong></summary>\n      {terminal === \"all\" && summary && <FlightScopeNote", "</span></strong>\n      {terminal === \"all\" && summary && <FlightScopeNote"],
 ["    </details>}\n    <div className=\"flight-zone-controls\"", "    </div>}\n    <div className=\"flight-zone-controls\""],
);
// Reverse only the exact history-read optimization. Keep every earlier UI
// hash and schedule check intact, including the A4 and holiday patches.
approvedCanonicalPatches["app/api/live/summary/route.ts"].unshift(
 ...JSON.parse(readFileSync("tests/fixtures/d1-read-guard-20261215-patches.json","utf8")),
);
// Reverse only the approved UI changes before checking the original hashes.
const salesGuidePatches=JSON.parse(readFileSync("tests/fixtures/airport-sales-guide-patches.json","utf8"));
assert.deepEqual(Object.keys(salesGuidePatches),["app/retailpulse-app.tsx","app/site-usage-guide.tsx","app/source-status.tsx","app/live-signals.tsx","app/airport-view.tsx","app/month-range-picker.tsx","app/airport-live-signals.tsx","app/layout.tsx"]);
for(const [file,edits] of Object.entries(salesGuidePatches)){
 (approvedCanonicalPatches[file]??=[]).unshift(...edits);
}
const wayfindingPatches=JSON.parse(readFileSync("tests/fixtures/airport-wayfinding-patches.json","utf8"));
assert.deepEqual(Object.keys(wayfindingPatches),["app/airport-live-signals.tsx","app/live-signals.tsx","app/retailpulse-app.tsx"]);
for(const [file,edits] of Object.entries(wayfindingPatches)) approvedCanonicalPatches[file].unshift(...edits);
// Restore the previous installation UI, daily chart and facility filters before checking the original locked bytes.
const installPatches=JSON.parse(readFileSync("tests/fixtures/mobile-install-patches.json","utf8"));
assert.deepEqual(Object.keys(installPatches),["app/globals.css","app/install-app.tsx","app/retailpulse-app.tsx","app/live-signals.tsx","app/airport-live-signals.tsx"]);
for(const [file,edits] of Object.entries(installPatches)) (approvedCanonicalPatches[file]??=[]).unshift(...edits);
// Normalize just the transfer ticket, then verify every other dispatcher byte.
approvedCanonicalPatches["lib/realtime-dispatch.ts"] = [
  ['import { transferAlarm } from "./transfer-window";\n\n',''],
  [`  const realtime = workflow === REALTIME_WORKFLOW_FILE;
  const transfer = realtime && transferAlarm(alarm);
  const inputs = realtime && alarm.getUTCHours() === 0 && alarm.getUTCMinutes() === 37
    ? { maintenance_utc: alarm.toISOString().slice(0, 16) + 'Z' }
    : transfer ? { transfer_utc: transfer }
    : realtime && ((alarm.getUTCHours() === 21 && alarm.getUTCMinutes() === 22) ||
                   (alarm.getUTCHours() === 22 && [22,52].includes(alarm.getUTCMinutes())))
      ? { daily_watch_utc: alarm.toISOString().slice(0, 16) + 'Z' } : undefined;`,
  `  const inputs = workflow === REALTIME_WORKFLOW_FILE && alarm.getUTCHours() === 0 && alarm.getUTCMinutes() === 37
    ? { maintenance_utc: alarm.toISOString().slice(0, 16) + 'Z' } : undefined;`],
];
// Reverse only the route split, intent preload and shared refresh changes.
const siteMotionPatches=JSON.parse(readFileSync("tests/fixtures/site-motion-data-patches.json","utf8"));
assert.deepEqual(Object.keys(siteMotionPatches),["app/[locale]/[slug]/page.tsx","app/live-summary.tsx","app/retailpulse-app.tsx"]);
for(const [file,edits] of Object.entries(siteMotionPatches)) (approvedCanonicalPatches[file]??=[]).unshift(...edits);
// Restore the exact previous facility and flight reads before checking the original UI hash.
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
 ...JSON.parse(readFileSync("tests/fixtures/airport-stored-read-patches.json","utf8")),
);
// Reverse only the canonical Korean guide entry, shared WebSite identifier and Korean site name.
approvedCanonicalPatches['app/sitemap.ts'].unshift([
 '    // Cloudflare redirects /service-guide.html to the extensionless Korean page.\n    { url: `${siteOrigin}/service-guide` },\n', ''
]);
approvedCanonicalPatches['app/layout.tsx'].unshift(['          "@id": `${siteOrigin}/#website`,\n','']);
approvedCanonicalPatches['app/seo-config.ts'].unshift(['"@id": `${siteOrigin}/#website`, ','']);
approvedCanonicalPatches['app/seo-config.ts'].unshift([
 'siteName: locale === "ko" ? "코리테일 KORETAIL" : "KORETAIL"', 'siteName: "KORETAIL"'
]);
// Reverse only the menu instrumentation, retaining the same original UI hash.
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(
  ["  function selectMenu(item: View) {\n    if (view !== item) {\n      if (item === 'airport') trackAction('nav_airport');\n      if (item === 'airport-countries') trackAction('nav_countries');\n      if (item === 'airport-prepare') trackAction('nav_prepare');\n      if (item === 'more') trackAction('nav_more');\n    }\n    if (item === 'airport-glance') recordHomeChoice();\n    navigate(item);\n  }\n\n  function recordHomeChoice() {\n    const tab = new URLSearchParams(window.location.search).get('insight');\n    if (view !== 'airport-glance' || (tab && tab !== 'overview')) trackAction('nav_home');\n  }\n\n  function goHome() {\n    recordHomeChoice();","  function goHome() {"],
  ["event.preventDefault(); selectMenu(item);","event.preventDefault(); navigate(item);"],
  ["event.preventDefault();selectMenu(item);","event.preventDefault();navigate(item);"],
);
// Reverse only the fixed analytics hooks. Preserve the locked surface hashes.
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(
  ["import {trackAction} from '../lib/personal-analytics';\n", ""],
  ["    if (next!==lang) trackAction('language_change');\n", ""],
);
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
  ["import {trackAction} from '../lib/personal-analytics';\n", ""],
  ["          onChange={(event) => { if (!query.trim() && event.target.value.trim()) trackAction('store_search'); setQuery(event.target.value); setLimit(60); }}\n", "          onChange={(event) => { setQuery(event.target.value); setLimit(60); }}\n"],
  ["        <input type=\"search\" value={query} placeholder={flightBoardText.hint[lang]} onChange={(event) => { if (!query.trim() && event.target.value.trim()) trackAction('flight_search'); setQuery(event.target.value); setVisibleCount(10); }} />\n", "        <input type=\"search\" value={query} placeholder={flightBoardText.hint[lang]} onChange={(event) => { setQuery(event.target.value); setVisibleCount(10); }} />\n"],
);
approvedCanonicalPatches["app/airport-view.tsx"].unshift(
  ["import {useFeatureTime} from './use-feature-time';\nimport {trackAction} from '../lib/personal-analytics';\n", ""],
  ["  useFeatureTime(concourse ? 'concourse' : section);\n", ""],
  ["  function selectDate(next: string | null) {\n    if (next !== date) trackAction('date_change');\n    setDate(next);\n  }\n", ""],
  ["      <DateNavigator lang={lang} date={date} onChange={selectDate} airportDates={!concourse} compactDatePicker\n", "      <DateNavigator lang={lang} date={date} onChange={setDate} airportDates={!concourse} compactDatePicker\n"],
);
// Reverse only the approved square Kori card and publisher logo in the test
// copy. Preserve the original website, routes and icon-family checks.
for(const file of ['app/layout.tsx','app/seo-config.ts']){
 approvedCanonicalPatches[file].unshift(['twitter: { card: "summary",','twitter: { card: "summary_large_image",']);
}
approvedCanonicalPatches['app/seo-config.ts'].unshift([
 '/og-kori-20261222.png`, width: 1200, height: 600, type: "image/png"',
 '/og-kori-20261216.jpg`, width: 1200, height: 630, type: "image/jpeg"',
]);
approvedCanonicalPatches['app/layout.tsx'].unshift([
 "          image: socialImage.url,\n          publisher: {\n            \"@type\": \"Organization\",\n            \"@id\": `${siteOrigin}/#publisher`,\n            name: \"KORETAIL\",\n            alternateName: \"코리테일\",\n            url: siteOrigin,\n            logo: { \"@type\": \"ImageObject\", url: `${siteOrigin}/icon-512-20261216.png`, width: 512, height: 512 },\n          },\n", '',
]);
// Google and AI discovery: reverse only the exact brand, source links and structured identity edits.
approvedCanonicalPatches["app/seo-config.ts"].unshift(
 ["코리테일(KORETAIL)에서 인천공항 T1·T2 출국장 대기시간, 오늘 출발편과 예상 출국객, 신라 인터넷 면세환율을 확인하세요.", "인천공항 T1·T2 출국장 대기시간, 오늘 출발편과 예상 출국객, 신라 인터넷 면세환율을 확인하세요."],
 ["KORETAIL shows Incheon International Airport (ICN) flights, hourly passenger forecasts, passenger trends by destination, exchange rates and duty-free allowances.", "Check Incheon Airport departures and arrivals, hourly passenger forecasts, route-country passenger trends, exchange rates and arrival allowances."],
 ["코리테일(KORETAIL)은 공항 근무자와 여행객을 위한 인천국제공항(ICN) 정보 서비스입니다. 출국장 대기시간의 관측 시각과 여객 예보, 월별 실적을 구분하는 법과 출처를 안내합니다.", "인천공항 항공편·여객 흐름과 여행 준비 정보를 제공하는 코리테일을 소개합니다. 자료의 출처와 기준일, 관측·예상·과거 기록의 차이를 안내합니다."],
 ["KORETAIL is a guide to Incheon International Airport (ICN) for airport staff and travelers. Learn how checkpoint observations, passenger forecasts and monthly traffic figures differ.", "What KORETAIL is, who it is for, which official data it uses, and how live, forecast and past data differ."],
 ["    publisher: { \"@id\": `${siteOrigin}/#publisher` },\n    ...(slug === \"about\" ? { mainEntity: { \"@id\": `${siteOrigin}/#website` } } : {}),\n    isPartOf: { \"@type\": \"WebSite\",", "    isPartOf: { \"@type\": \"WebSite\","],
);
approvedCanonicalPatches["app/layout.tsx"].unshift(
 ["          image: socialImage.url,\n          about: { \"@type\": \"Airport\", name: \"인천국제공항\", alternateName: \"Incheon International Airport\", iataCode: \"ICN\" },\n          subjectOf: { \"@id\": `${siteOrigin}/ko/about` },", "          image: socialImage.url,"],
);
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(
 ["코리테일(KORETAIL)은 공항 근무자와 여행객을 위한 인천국제공항(ICN) 정보 서비스입니다. 이름은 Korea와 Retail을 합쳐 지었습니다. 터미널별 출국장 대기시간과 시간대별 예상 승객 수, 목적지별 출발편을 자료의 기준 시각과 함께 보여줍니다.", "인천공항 항공편·여객 흐름과 여행 준비 정보를 중심으로 제공하는 코리테일 KORETAIL은 Korea와 Retail을 합친 이름입니다. 자료별 기준일과 출처를 함께 안내합니다."],
 ["KORETAIL (코리테일) helps airport staff and travelers check departures, checkpoint wait times and hourly passenger forecasts at Incheon International Airport (ICN). The name combines Korea and Retail. Each source has its own reporting date or time.", "KORETAIL combines Korea and Retail, focusing on Incheon Airport flights, passenger trends and travel preparation, with source dates and references."],
 ["      <SiteUsageGuide lang={lang}>\n        {lang === \"ko\" && <section aria-labelledby=\"koretail-sources\">\n          <h3 data-heading=\"subsection\" id=\"koretail-sources\"><span className=\"heading-marker\" aria-hidden=\"true\"/>코리테일 자료와 출처</h3>\n          <p>코리테일의 공식 주소는 <Link prefetch={false} href=\"/ko\">koretaildata.com</Link>입니다. 현재는 인천공항 정보를 중심으로 운영합니다. 서울 상권별 혼잡도와 소비 정보는 더 이상 제공하지 않습니다.</p>\n          <p><Link prefetch={false} href=\"/ko/airport\">공항현황</Link>에서 출국장과 관측 시각을 먼저 확인하세요. <Link prefetch={false} href=\"/ko/airport-guides/departure-wait\">출국장 대기시간 안내</Link>에서 대기시간에 포함되는 구간과 인천공항의 터미널별 원문을 볼 수 있습니다.</p>\n          <p>시간대별 예상 승객 수는 예보입니다. 실제로 몇 명이 출국했는지는 <Link prefetch={false} href=\"/ko/airport-guides/monthly-passengers\">월별 여객 통계</Link>에서 집계 기간과 출처를 함께 확인하세요.</p>\n        </section>}\n      </SiteUsageGuide>\n    </section>", "      <SiteUsageGuide lang={lang} />\n    </section>"],
);
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(["import Link from 'next/link';\n", ""]);
approvedCanonicalPatches["app/site-usage-guide.tsx"].unshift(
 ["export function SiteUsageGuide({ lang, children }: { lang: Lang; children?: React.ReactNode }) {", "export function SiteUsageGuide({ lang }: { lang: Lang }) {"],
 ["    {children}\n", ""]
);
approvedCanonicalPatches["app/seo-config.ts"].unshift(["  // Only list links present in the rendered Korean documents. Keep filters\n  // and entry-state parameters out of the public page relationships.\n  const relatedPaths = locale !== \"ko\" ? [] : slug === \"about\"\n    ? [\"/service-guide\", \"/ko\", \"/ko/airport\", ...airportTravelGuidePaths]\n    : !slug ? [\"/service-guide\", \"/ko/about\", \"/ko/airport\"] : [];\n  const webPage = {\n    ...(relatedPaths.length ? { relatedLink: relatedPaths.map(path => siteOrigin + path) } : {}),", "  const webPage = {"]);
approvedCanonicalPatches["app/sitemap.ts"].unshift(
 [" * Dynamic pages omit lastModified. A scheduled collection or the current", " * lastModified is intentionally omitted. A scheduled collection or the current"],
 ["    // Static introduction: the source explanation and canonical links changed\n    // in ff39576 and cccc911 on this date. Review on material editorial edits.\n    { url: `${siteOrigin}/service-guide`, lastModified: \"2026-12-20\" },", "    { url: `${siteOrigin}/service-guide` },"]
);
// Owner-approved Bing verification on the production origin only. Keep the original UI digest.
approvedCanonicalPatches["app/layout.tsx"].unshift([
  "    other: {\n      ...(process.env.NAVER_SITE_VERIFICATION?.trim() ? { 'naver-site-verification': process.env.NAVER_SITE_VERIFICATION.trim() } : {}),\n      ...(!isStagingDeployment && siteOrigin === \"https://koretaildata.com\" ? { 'msvalidate.01': \"7B1CE6B3985F4C6019AEB672BA70197F\" } : {}),\n    },",
  "    ...(process.env.NAVER_SITE_VERIFICATION?.trim() ? { other: { 'naver-site-verification': process.env.NAVER_SITE_VERIFICATION.trim() } } : {}),"
]);
// Owner-approved More appearance switch and pre-paint palette. Preserve the original digest for every other byte.
approvedCanonicalPatches["app/layout.tsx"].unshift(
  ["import \"./appearance.css\";\nimport { appearanceScript } from \"./appearance-boot\";\n", ""],
  ["        <script dangerouslySetInnerHTML={{__html:appearanceScript}} />\n", ""],
);
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(
  ["import {Appearance} from './appearance';\n", ""],
  ["      <Appearance lang={lang} />\n", ""],
);
// Only the approved forecast wording may differ from the locked screens.
approvedCanonicalPatches["app/live-signals.tsx"].unshift(
  ["예상 입국객 최다 시간\", en", "예상 입국 피크\", en"],
  [" \"예상 최다 시간\", en", " \"예상 피크\", en"],
  [" 합계와 최다 시간은 표시하지", " 합계와 피크는 표시하지"],
  [" \"…가 출국객 최다입니다 (", " \"…가 오늘 피크입니다 ("],
  ["ame \"출국객 최다 07:0", "ame \"오늘 피크 07:0"],
  ["· 오늘 최다 예상 인원의 ${s", "· 오늘 피크의 ${s"],
  ["ko: `출국객 최다 ${ba", "ko: `오늘 피크 ${ba"],
  ["누락 · 최다 시간 미표시\", en", "누락 · 피크 판단 안 함\", en"],
);
approvedCanonicalPatches["app/retailpulse-app.tsx"].unshift(
  ["ko: \"최근 터미널별 출국객 비율을 비교할 수 있습니다.\", en: \"Compare recent departure shares by terminal.\", zh: \"可比较近期各航站楼的出境旅客占比。\", ja: \"最近のターミナル別の出国者の割合を比較できます。", "ko: \"이용할 터미널이 최근 더 붐비는 쪽인지 미리 가늠할 수 있습니다.\", en: \"It tells you in advance whether your terminal is the busier one lately.\", zh: \"可提前判断您将使用的航站楼近期是否更为繁忙。\", ja: \"利用するターミナルが最近混んでいる側かを事前に把握できます。"],
);
approvedCanonicalPatches["app/seo-config.ts"].unshift(
  ["출국객과 출국객 최다 시간, 실제 ", "출국객과 피크, 실제 "],
);
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
  ["ko: \"출국객 최다\", en", "ko: \"오늘 피크\", en"],
  ["ko: \"출국객 최다 · 공식", "ko: \"오늘 피크 · 공식"],
);
// Only two insertions for the owner's standby recovery check. Keep all original hashes.
approvedCanonicalPatches['app/api/live/summary/route.ts'].unshift(
  ["  // Keep the standby aggregate independently verifiable without replacing the official display.\n  const standby = dayRelation === 'TODAY' && hasOfficialSchedule && partialSchedule.length > 0 && partialSchedule.length <= 2000\n    ? summarizeScheduledBriefing(partialSchedule, serviceDate, lookupAirline) : null;\n", ''],
  ["      ...(standby?.scheduled.length ? { standbySchedule: standby } : {}),\n", ''],
);
// Flight search analytics only. Restore the prior handlers before checking the locked markup.
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
  ["import {useFlightSearchUsage} from './use-flight-search-usage';\n",""],
  ["  const usage=useFlightSearchUsage();\n",""],
  ["  const searchMatch=scoped.length>0 ? true : (!flights.length || loaded?.truncated || fallback) ? null : false;\n",""],
  ["        <input type=\"search\" value={query} placeholder={flightBoardText.hint[lang]} onBlur={()=>usage?.finish(searchMatch)}\n        onKeyDown={event=>{if(event.key==='Enter') usage?.finish(searchMatch,event.nativeEvent.isComposing || event.nativeEvent.keyCode===229);}}\n        onChange={(event) => { usage?.edit(Boolean(query.trim()),Boolean(event.target.value.trim())); setQuery(event.target.value); setVisibleCount(10); }} />\n","        <input type=\"search\" value={query} placeholder={flightBoardText.hint[lang]} onChange={(event) => { if (!query.trim() && event.target.value.trim()) trackAction('flight_search'); setQuery(event.target.value); setVisibleCount(10); }} />\n"],
);
// Reuse only a completed map response. Keep the original board read and UI lock.
approvedCanonicalPatches["app/airport-live-signals.tsx"].unshift(
  ["import {cachedBoardFlights} from './flights-client';\n", ""],
  ["const request = cachedBoardFlights(requestDate) ?? readStoredJson<", "readStoredJson<"],
  ["signal: controller.signal });\n    request.catch(() => null)", "signal: controller.signal })\n      .catch(() => null)"],
);
// Reconnect only after an offline summary failure. Keep all other protected bytes locked.
approvedCanonicalPatches["app/live-summary.tsx"].unshift(
  ["isValidSummaryRefreshPayload(payload, date, cached?.value)", "isValidSummaryRefreshPayload(payload, date)"],
  ["recheckAt: number; failures: number; failedOffline?: boolean };", "recheckAt: number; failures: number };"],
  ["    // A disconnected phone can reconnect well before the normal retry timer.\n    // Fresh data and failures while online still respect their original cadence.\n    const reconnected = cached.failedOffline && navigator.onLine;\n    if (!reconnected && cached.recheckAt > Date.now()) return cached.value;", "    if (cached.recheckAt > Date.now()) return cached.value;"],
  ["      summaryCache.set(key, { value: retained, failures, failedOffline: typeof navigator !== \"undefined\" && navigator.onLine === false,", "      summaryCache.set(key, { value: retained, failures,"],
);
// Reverse only the one-shot summary read to compare against the original UI.
const summaryStartPatches=JSON.parse(readFileSync('tests/fixtures/summary-start-20261226-approved-patches.json','utf8'));
assert.deepEqual(Object.keys(summaryStartPatches),['app/[locale]/page.tsx','app/[locale]/[slug]/page.tsx','app/live-summary.tsx']);
for (const [file,patches] of Object.entries(summaryStartPatches)) approvedCanonicalPatches[file].unshift(...patches);
// Only normalize the source-cache adapter. All prior byte locks still apply.
approvedCanonicalPatches['app/api/live/summary/route.ts'].unshift(
  ["import { readSummaryGroups } from \"../../../../lib/summary-source-cache\";\n", ""],
  ["  const readResult = scope.cache && scope.origin && !scope.includeSeoul\n    ? await readSummaryGroups(client, groups, shardReads ? 46 : 50, clock, {cache:scope.cache,origin:scope.origin}, !!cached?.totals)\n    : shardReads\n", "  const readResult = shardReads\n"],
);
// The historical fallback changes only API recovery for a failed primary
// read. Keep the existing SQL, normal responses and all earlier locks pinned.
(approvedCanonicalPatches['app/api/live/flights/route.ts'] ??= []).unshift(
  ['import { flightFallback } from "../../../../lib/history-serving";\n', ''],
  ['\n      .catch(error => flightFallback(error, serviceDate, Date.parse(generatedAt)));', ';'],
  ["'archiveFallback' in result ? 'no-store' : ", ''],
);
approvedCanonicalPatches['app/api/live/summary/route.ts'].unshift(
  ['import { recoverSummaryDay, type HistoryLookup } from "../../../../lib/history-serving";\n', ''],
  ['  historyLookup?: HistoryLookup;\n', ''],
  ["  const archiveFallback = dayRelation === 'PAST' && readResult.failedGroups.length\n    ? await recoverSummaryDay(readResult, serviceDate, now, scope.historyLookup) : undefined;\n", ''],
  ['    ...(archiveFallback ? { archiveFallback } : {}),\n', ''],
);
// Pin only the independent cache lookup and per-request day totals. The
// original protected route, including its SQL and public fields, must still match.
approvedCanonicalPatches['app/api/live/summary/route.ts'].unshift(
  ["import { readSummaryGroups, readSummarySnapshot } from \"../../../../lib/summary-source-cache\";\n","import { readSummaryGroups } from \"../../../../lib/summary-source-cache\";\n"],
  ["  // Only history determines the SQL shape. Fetch independent inputs in the\n  // same wave, and still check their source versions against fresh D1 health.\n  const sourceCache = scope.cache && scope.origin && !scope.includeSeoul\n    ? {cache:scope.cache,origin:scope.origin} : undefined;\n  const snapshot = sourceCache && readSummarySnapshot(clock,sourceCache);\n",""],
  ["  const readResult = sourceCache\n    ? await readSummaryGroups(client, groups, shardReads ? 46 : 50, clock, sourceCache, !!cached?.totals, snapshot)\n","  const readResult = scope.cache && scope.origin && !scope.includeSeoul\n    ? await readSummaryGroups(client, groups, shardReads ? 46 : 50, clock, {cache:scope.cache,origin:scope.origin}, !!cached?.totals)\n"],
  ["  // Share partial as well as complete results across all three scopes for\n  // this request. Only complete past days can enter the shared history.\n  const totalsByDate: Record<string, ReturnType<typeof dayTotals>> = {...cached?.totals};\n  for (const date of [...pastDays, serviceDate]) {\n    totalsByDate[date] ??= dayTotals(monthRowsByDate.get(date) ?? [], date);\n  }\n","  let pastTotals = cached?.totals;\n"],
  ["      const {all, T1, T2} = totalsByDate[date];\n","      const {all, T1, T2} = dayTotals(monthRowsByDate.get(date) ?? [], date);\n"],
  ["    await history.write({flights: historicalFlightCounts, totals: Object.keys(totals).length === pastDays.length ? totals : undefined});\n","    if (Object.keys(totals).length === pastDays.length) pastTotals = totals;\n    await history.write({flights: historicalFlightCounts, totals: pastTotals});\n"],
  ["    all: buildMonthToDate(monthRowsByDate, serviceDate, \"all\", totalsByDate),\n    T1: buildMonthToDate(monthRowsByDate, serviceDate, \"T1\", totalsByDate),\n    T2: buildMonthToDate(monthRowsByDate, serviceDate, \"T2\", totalsByDate),\n","    all: buildMonthToDate(monthRowsByDate, serviceDate, \"all\", pastTotals),\n    T1: buildMonthToDate(monthRowsByDate, serviceDate, \"T1\", pastTotals),\n    T2: buildMonthToDate(monthRowsByDate, serviceDate, \"T2\", pastTotals),\n"],
);
// Full-month scrubbing replaces horizontal scrolling. Restore only these exact hunks for the original lock.
approvedCanonicalPatches['app/live-signals.tsx'].unshift(
  ["  const active = selected ?? (compact ? today : null);\n  if (!days.length) return null;","  const active = selected ?? (compact ? today : null);\n  const scroller=useRef<HTMLDivElement>(null);\n  const lastDate=days.at(-1)?.date;\n  useEffect(()=>{\n    const track=scroller.current;\n    if (!track) return;\n    const target = track.querySelector<HTMLButtonElement>('button[aria-pressed=\"true\"]');\n    // Keep today's column in view even when the series extends into tomorrow.\n    track.scrollLeft = target ? target.offsetLeft + (target.offsetWidth - track.clientWidth)/2 : track.scrollWidth;\n  },[lastDate, compact, today]);\n  const popup=useRef<HTMLSpanElement>(null);\n  useEffect(()=>{\n    const rail=scroller.current, label=popup.current;\n    const target=rail?.querySelector<HTMLButtonElement>('button[aria-pressed=\"true\"]');\n    if(!rail||!label||!target)return;\n    const position=()=>{\n      const x=target.offsetLeft+target.offsetWidth/2, left=rail.scrollLeft;\n      const inset=label.offsetWidth/2+4;\n      label.style.left=Math.min(left+rail.clientWidth-inset,Math.max(left+inset,x))+'px';\n      label.style.visibility=x<left||x>left+rail.clientWidth?'hidden':'visible';\n    };\n    position();\n    const observer=new ResizeObserver(position);\n    observer.observe(rail);\n    rail.addEventListener('scroll',position,{passive:true});\n    return ()=>{observer.disconnect();rail.removeEventListener('scroll',position);};\n  },[active,lastDate,days,compact]);\n  if (!days.length) return null;"],
  ["  // Keep full-width touch targets while drawing a slimmer mark.\n  const barWidth = Math.min(4, slot * 0.68);\n  const maxDay = days.reduce((best, day) => Math.max(best, day.total ?? 0), 0);\n  const showEachValue = days.length <= 5;\n  // Map a captured touch to the entire month, including when it crosses button boundaries.\n  function scrub(event:React.PointerEvent<HTMLDivElement>){\n    if(!event.isPrimary)return;\n    const {left,width}=event.currentTarget.getBoundingClientRect();\n    if(width<=0)return;\n    const index=Math.floor((event.clientX-left)*slots/width);\n    const date=days[Math.max(0,Math.min(days.length-1,index))].date;\n    if(active!==date)setActive(date);\n  }","  // Keep full-width touch targets while drawing a slimmer mark.\n  const barWidth = Math.min(3, slot * 0.36);\n  const maxDay = days.reduce((best, day) => Math.max(best, day.total ?? 0), 0);\n  const showEachValue = days.length <= 5;\n  // The plot, tick labels and touch targets move together. The readout\n  // stays outside the scroll region so it always fits the phone.\n  const plotStyle = { minWidth: days.length > 5 ? slots * 44 : undefined };"],
  ["  const ticks = days.length <= 9 ? days.map((_, index) => index) : [0, 4, 9, 14, 19, 24, 29].filter((index) => index < days.length);\n  if (days.length > 9 && ticks.at(-1)!==days.length-1) {\n    if(days.length-1-ticks.at(-1)!<3)ticks.pop();\n    ticks.push(days.length-1);\n  }","  const ticks = days.length <= 9 ? days.map((_, index) => index) : [0, 4, 9, 14, 19, 24, 29].filter((index) => index < days.length);\n  if (days.length > 9 && days.length - 1 - ticks[ticks.length - 1] >= 2) ticks.push(days.length - 1);"],
  ["    </figcaption>\n    <div className=\"airport-month-scroll\">\n    <div className=\"airport-month-plot\">\n      {activeIndex>=0&&<span style={{left:'clamp(78px, '+x(shown)+'%, 100% - 78px)'}} className=\"month-chart-tip\" aria-hidden=\"true\">\n        {isToday && '오늘 '}{shortDay(shownDay.date)} <b>{shownDay.total===null?airportTodayText.unavailable[lang]:Math.round(shownDay.total).toLocaleString(numberLocale)+unit}</b>","    </figcaption>\n    <div className=\"airport-month-scroll\" ref={scroller}>\n    <div className=\"airport-month-plot\" style={plotStyle}>\n      {activeIndex>=0&&<span ref={popup} className=\"month-chart-tip\" aria-hidden=\"true\">\n        {isToday && '오늘 '}{shortDay(shownDay.date)} <b>{shownDay.total===null?airportTodayText.unavailable[lang]:Math.round(shownDay.total).toLocaleString(numberLocale)+unit}</b>"],
  ["      </div>}\n      <div className=\"airport-month-picks\"\n        onPointerDown={e=>{if(e.isPrimary&&e.pointerType!=='mouse')e.currentTarget.setPointerCapture(e.pointerId)}}\n        onPointerMove={scrub} role=\"group\" aria-label={mtdCopy.daily[lang]}>\n        {days.map((day) => <button key={day.date} type=\"button\" aria-pressed={day.date === shownDay.date} aria-current={day.date === today ? 'date' : undefined} style={{ flex: `0 0 ${100 / slots}%` }}\n          onClick={() => setActive(day.date)} onPointerDown={()=>setActive(day.date)} onFocus={() => setActive(day.date)}\n          onKeyDown={e=>{","      </div>}\n      {/* A keyboard scroll can move a bar under a stationary pointer. Only actual mouse movement should change that selection. */}\n      <div className=\"airport-month-picks\" role=\"group\" aria-label={mtdCopy.daily[lang]}>\n        {days.map((day) => <button key={day.date} type=\"button\" aria-pressed={day.date === shownDay.date} aria-current={day.date === today ? 'date' : undefined} style={{ flex: `0 0 ${100 / slots}%` }}\n          onClick={() => setActive(day.date)} onPointerDown={()=>setActive(day.date)} onPointerMove={e=>{if(e.pointerType==='mouse')setActive(day.date);}} onFocus={() => setActive(day.date)}\n          onKeyDown={e=>{"],
  ["    </div>\n    <div className=\"airport-month-ticks\" aria-hidden=\"true\">\n      {ticks.map((index) => <span key={index} style={{ left: `${Math.min(96, Math.max(4, (x(index) / width) * 100))}%`, transform: 'translateX(-50%)' }}>{showEachValue ? shortDay(days[index].date) : Number(days[index].date.slice(8, 10))}</span>)}\n    </div>","    </div>\n    <div className=\"airport-month-ticks\" style={plotStyle} aria-hidden=\"true\">\n      {ticks.map((index) => <span key={index} style={{ left: `${Math.min(97.5, Math.max(2.5, (x(index) / width) * 100))}%`, transform: 'translateX(-50%)' }}>{showEachValue ? shortDay(days[index].date) : Number(days[index].date.slice(8, 10))}</span>)}\n    </div>"],
  ["    <p className=\"airport-month-readout\" aria-live=\"polite\">\n      <button type=\"button\" aria-label={{ko:'이전 날짜',en:'Previous day',zh:'前一天',ja:'前日'}[lang]} disabled={shown===0} onClick={()=>{setActive(days[shown-1].date);}}>‹</button>\n      <span>{shortDay(shownDay.date)}</span>","    <p className=\"airport-month-readout\" aria-live=\"polite\">\n      <button type=\"button\" aria-label={{ko:'이전 날짜',en:'Previous day',zh:'前一天',ja:'前日'}[lang]} disabled={shown===0} onClick={()=>{setActive(days[shown-1].date);scroller.current?.querySelectorAll('button')[shown-1]?.scrollIntoView({block:'nearest',inline:'nearest'});}}>‹</button>\n      <span>{shortDay(shownDay.date)}</span>"],
  ["      <small>{mtdCopy.cumulative[lang]} {cumulative[shown] === null ? airportTodayText.unavailable[lang] : `${Math.round(cumulative[shown]!).toLocaleString(numberLocale)}${unit}`}</small>\n      <button type=\"button\" aria-label={{ko:'다음 날짜',en:'Next day',zh:'后一天',ja:'翌日'}[lang]} disabled={shown===days.length-1} onClick={()=>{setActive(days[shown+1].date);}}>›</button>\n    </p>","      <small>{mtdCopy.cumulative[lang]} {cumulative[shown] === null ? airportTodayText.unavailable[lang] : `${Math.round(cumulative[shown]!).toLocaleString(numberLocale)}${unit}`}</small>\n      <button type=\"button\" aria-label={{ko:'다음 날짜',en:'Next day',zh:'后一天',ja:'翌日'}[lang]} disabled={shown===days.length-1} onClick={()=>{setActive(days[shown+1].date);scroller.current?.querySelectorAll('button')[shown+1]?.scrollIntoView({block:'nearest',inline:'nearest'});}}>›</button>\n    </p>"],
);
// Only the translated exchange source descriptions change. Preserve all previous SEO hashes.
approvedCanonicalPatches["app/seo-config.ts"].unshift(
  ["한국수출입은행 자료로 계산한 참고용 면세환율을 확인하세요.","신라 인터넷 면세환율을 확인하세요."],
  ["passenger trends by destination, indicative duty-free rates based on Export-Import Bank of Korea data and duty-free allowances.","passenger trends by destination, exchange rates and duty-free allowances."],
  ["查看仁川机场T1主楼、卫星厅和T2的出发航班、目的地、出境区等候时间及根据韩国进出口银行数据计算的免税参考汇率。","一览仁川机场T1主楼、卫星厅和T2的出发航班、目的地及官方出境区等候。"],
  ["仁川空港のT1本館・搭乗棟・T2の出発便、目的地、出国場の待ち時間と、韓国輸出入銀行のデータから算出した免税参考レートを確認できます。","仁川空港のT1本館・搭乗棟・T2の出発便、目的地と公式出国場の待ち時間を一覧で確認できます。"],
);
approvedCanonicalPatches["app/live-summary.tsx"].unshift(...[["import {useFastWaits} from './fast-waits';\n",""],["return useFastWaits(state.key === key ? state.value : undefined);","return state.key === key ? state.value : undefined;"]]);
function protectedUiBytes(file){
 const bytes=readFileSync(file);if(!approvedCanonicalPatches[file])return bytes;
 let source=bytes.toString('utf8');
 for(const [approved,original] of approvedCanonicalPatches[file]){
  assert.equal(source.split(approved).length-1,1,file+' approved canonical expression must occur once');
  source=source.replace(approved,original);
 }
 return Buffer.from(source,'utf8');
}
test('no new recurring schedule and protected UI remains byte-identical outside exact approved canonical edits',()=>{
  const locks=JSON.parse(readFileSync('tests/fixtures/phase2-locks.json','utf8'));
  for(const file of readdirSync('.github/workflows')){
    const current=readWorkflowFacts(file,readFileSync('.github/workflows/'+file,'utf8'));
    if(file==='collect-sales.yml'){assert.deepEqual(locks.crons[file],['7 22 * * 6']);assert.deepEqual(current.crons,[],'owner retired the Seoul-only weekly schedule');}
    else if(file==='collect-transfer.yml'){
      assert.deepEqual(locks.crons[file],['10,30 8 * * *','0 9,10 * * *']);
      assert.deepEqual(current.crons,[],'transfer uses tagged realtime slots exclusively');
      assert.ok(current.triggers.includes('workflow_call'));
    }
    else assert.deepEqual(current.crons,locks.crons[file]??[],file);
  }
  for(const [file,expected] of Object.entries(locks.protectedFiles))assert.equal(createHash('sha256').update(protectedUiBytes(file)).digest('hex'),expected,file);
  const workflow=readWorkflowFacts('operational-memory.yml',readFileSync('.github/workflows/operational-memory.yml','utf8'));assert.deepEqual(workflow.triggers,['workflow_dispatch']);
});
test('real schema version used; unavailable remains unknown; companion source included',()=>{assert.equal(observedContract('KMA_VILAGE_FCST',{schema_version:'weather-v1'}),'weather-v1');assert.equal(observedContract('KMA_VILAGE_FCST',{schema_version:'unavailable'}),'UNKNOWN_CONTRACT');assert.deepEqual(sourceIdsForRun('seoul_realtime'),['SEOUL_CITYDATA_PPLTN','SEOUL_CITYDATA_CMRCL']);});
test('empty actual database is not successful coverage or forecast skill',async()=>{const {db}=setup();const measured=await measureSource(db,'SEOUL_CITYDATA_PPLTN',at);assert.equal(measured.dataValid,false);assert.equal(measured.publicValid,null);const forecasts=await readForecastEvidence(db,at);assert.equal(forecasts.length,4);assert.ok(forecasts.every(row=>row.state==='UNKNOWN'&&!row.performanceClaimAllowed));});
test('storage read failure is unknown, never empty or successful',async()=>{const {db}=setup();db.raw.exec('ALTER TABLE seoul_realtime_area RENAME TO missing_seoul');const measured=await measureSource(db,'SEOUL_CITYDATA_PPLTN',at);assert.equal(measured.storageReadFailed,true);assert.equal(measured.storedRows,null);assert.equal(measured.storageValid,null);});
test('HTTP-shaped empty public body is not publication evidence',()=>{assert.equal(matchPublicEvidence({observedAt:at,storageValid:true,sourceId:'SEOUL_CITYDATA_PPLTN',sample:[]},{status:200}),null);});
test('usage unknown remains unknown despite an observed lower bound',()=>{const [usage]=observedUsage([{day:'2026-09-13',source_id:'x',executions:4,provider_requests:2,provider_measured:1,rows_read:20,rows_written:4}]);assert.equal(usage.quotaPercent,null);assert.equal(usage.providerRequests.upperBound,null);});
test('absent/null/invalid D1 counters remain unmeasured, not an exact zero',async()=>{
 for(const value of [undefined,null,-1,'0']) {
   const db=new CloudflareD1RestDatabase('acct','db','test',async()=>({ok:true,status:200,json:async()=>({success:true,result:[{success:true,results:[],meta:{rows_read:value,rows_written:0}}]})}));
   await db.prepare('SELECT 1').all();assert.equal(db.usageSnapshot().unmeasuredStatements,1);
 }
});
test('observational bookkeeping does not rerun providers and duplicate run does not double usage',async()=>{
 const {db,memory}=setup();const measurement={sourceId:parts.sourceId,contractVersion:parts.contractVersion,observedAt:at,run:{status:'SUCCESS'},health:null,runId:'r',storedRows:3,storageReadFailed:false,coverage:'COMPLETE',failureClass:null,detail:'storage verified',sample:[],dataValid:true,storageValid:true,publicValid:null};
 await saveMeasurement(memory,measurement,'r',{providerRequests:2,rowsRead:10,rowsWritten:3});
 await saveMeasurement(memory,{...measurement,observedAt:later},'r',{providerRequests:2,rowsRead:10,rowsWritten:3});
 const row=db.raw.prepare('SELECT * FROM operational_usage_daily').get();assert.equal(row.executions,1);assert.equal(row.provider_requests,2);
 assert.equal(db.raw.prepare('SELECT last_good_at FROM operational_source_state').get().last_good_at,null);
});
test('pre-migration collector observer stays dormant without changing a result',async()=>{const db=new SqliteD1(':memory:',false);const result={source:'weather',status:'SUCCESS',records:0};assert.equal((await recordExistingCompletion(db,result,{runId:'r',startedAt:at,completedAt:later,attempt:1})).state,'DORMANT_MIGRATION_UNAVAILABLE');assert.equal(result.status,'SUCCESS');});

function insert(db,table,row){const keys=Object.keys(row);db.raw.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...Object.values(row));}
function populationFixture(db) {
 const source='SEOUL_CITYDATA_PPLTN',observed='2026-09-13T15:00:00+09:00';
 insert(db,'collector_runs',{run_id:'observed-run',source_id:source,started_at:at,finished_at:at,status:'SUCCESS',records_read:4,records_written:4});
 insert(db,'source_health',{source_id:source,status:'LIVE',last_retrieved_at:at,schema_version:'population-v1'});
 const areas={};
 for(const area of ['hongdae','itaewon','myeongdong','seongsu']) {
   insert(db,'seoul_realtime_area',{id:area,source_id:source,record_origin:'LIVE',area,area_code:area,area_name:area,congestion_level:2,
     congestion_label:'normal',population_min:100,population_max:200,observed_at:observed,retrieved_at:at,freshness:'LIVE',schema_version:'population-v1',quality_status:'VALID',source_hash:area});
   areas[area]={realtime:{observedAt:observed,populationMin:100,populationMax:200,schemaVersion:'population-v1',areaCode:area}};
 }
 return {mode:'live-summary',serviceDateKst:'2026-09-13',areas};
}
test('real four-area stored ranges match public projection; only all layers earn lastGood',async()=>{
 const {db,memory}=setup(),body=populationFixture(db),m=await measureSource(db,'SEOUL_CITYDATA_PPLTN',at);
 assert.equal(m.dataValid,true);assert.equal(m.storageValid,true);assert.equal(m.contractVersion,'population-v1');
 await saveMeasurement(memory,m,'observed-run',{providerRequests:null,rowsRead:null,rowsWritten:null});
 assert.equal(db.raw.prepare('SELECT last_good_at FROM operational_source_state').get().last_good_at,null);
 verifyPublicMeasurement(m,{today:body,tomorrow:null});assert.equal(m.publicValid,true);
 await saveMeasurement(memory,{...m,observedAt:later},'observed-run',{providerRequests:null,rowsRead:null,rowsWritten:null});
 assert.equal(db.raw.prepare('SELECT last_good_at FROM operational_source_state').get().last_good_at,later);
 assert.equal(evaluateSource(sourceObservation(m,'collect-realtime.yml',900000),at).walk.state,'HEALTHY');
 body.areas.hongdae.realtime.populationMax=201;verifyPublicMeasurement(m,{today:body,tomorrow:null});
 assert.equal(m.failureClass,'PUBLICATION_MISMATCH');assert.equal(evaluateSource(sourceObservation(m,'collect-realtime.yml',900000),at).walk.state,'PUBLICATION_MISMATCH');
});
test('invalid stored payload or unknown completion cannot hide behind a successful run',async()=>{
 const {db}=setup();populationFixture(db);db.raw.exec("UPDATE seoul_realtime_area SET population_max=99 WHERE area='hongdae'");
 const m=await measureSource(db,'SEOUL_CITYDATA_PPLTN',at);assert.equal(evaluateSource(sourceObservation(m,'collect-realtime.yml',900000),at).walk.state,'INVALID_PAYLOAD');
 db.raw.exec("UPDATE seoul_realtime_area SET population_max=200; UPDATE collector_runs SET finished_at=NULL");
 assert.equal((await measureSource(db,'SEOUL_CITYDATA_PPLTN',at)).dataValid,null);
});
test('A5 publication requires both dates and exact terminal hours, never matching totals alone',()=>{
 const sample=['2026-09-13','2026-09-14'].flatMap((day,i)=>['T1','T2'].flatMap(terminal=>[0,12].map(hour=>({terminal,direction:'departure',isAggregate:1,targetDate:day,
   timeBandRaw:String(hour),targetStartAt:`${day}T${String(hour).padStart(2,'0')}:00:00+09:00`,
   targetEndAt:hour===0?`${day}T12:00:00+09:00`:`2026-09-${15+i-1}T00:00:00+09:00`,expectedPassengers:hour===0?100:200,retrievedAt:at}))));
 const bodies=['2026-09-13','2026-09-14'].map(day=>{const s=summarizeTodayPassengerForecast(sample.filter(r=>r.targetDate===day),day);
   return {mode:'live-summary',serviceDateKst:day,airport:{todayExpectedPassengersTotal:s.total,todayExpectedPassengersByTerminal:s.totalByTerminal,
     passengerForecastRetrievedAtByTerminal:s.retrievedAtByTerminal,passengerForecastTimelineByTerminal:s.timelineByTerminal}};});
 const m={sourceId:'INCHEON_PASSENGER_FORECAST',storageValid:true,observedAt:at,sample};
 assert.equal(matchPublicBundle(m,{today:bodies[0],tomorrow:bodies[1]}),true);
 assert.equal(matchPublicBundle(m,{today:bodies[0],tomorrow:null}),null);
 [bodies[1].airport.passengerForecastTimelineByTerminal.T1[0].expectedPassengers,bodies[1].airport.passengerForecastTimelineByTerminal.T1[1].expectedPassengers]=[200,100];
 assert.equal(matchPublicBundle(m,{today:bodies[0],tomorrow:bodies[1]}),false);
});
test('existing scheduled recovery records deduplicated incident events without inventing public proof',async()=>{
 const {db,memory}=setup();await memory.recordEvent(failure('old',{at:'2026-09-13T05:00:00Z',parts:{...parts,contractVersion:'UNKNOWN_CONTRACT'}}));
 const result={source:'weather_recovery',status:'SUCCESS',records:0,mode:'RECOVERY',providerRequests:0},context={runId:'existing-1',startedAt:at,completedAt:later,attempt:1};
 await recordExistingCompletion(db,result,context);await recordExistingCompletion(db,result,context);
 const incident=(await memory.incidents()).find(r=>r.failureClass==='STALE');assert.equal(incident.recoveryAttempts,1);assert.equal(incident.currentState,'DEGRADED');
 const attempts=await memory.attempts(parts.sourceId,'2026-09-13');assert.equal(attempts.length,1);assert.equal(attempts[0].verified,false);assert.equal(attempts[0].publicValid,null);
});
async function forecastFixture(db,{futureInput=false,badOutcome=false,missingOutcomeHours=[]}={}) {
 const cutoff='2026-09-11T10:00:00Z';
 for(let h=0;h<24;h++) {const id='forecast-'+h,target=`2026-09-12T${String(h).padStart(2,'0')}:00:00+09:00`;
 const samples=['2026-09-05','2026-08-29'].map(day=>({observedAt:`${day}T${String(h).padStart(2,'0')}:05:00+09:00`,retrievedAt:futureInput?at:`${day}T${String(h).padStart(2,'0')}:06:00+09:00`,populationMin:100,populationMax:200,sourceHash:day,qualityStatus:'VALID',recordOrigin:'LIVE',schemaVersion:'population-v1'}));
 insert(db,'predictions',{prediction_id:id,created_at:cutoff,target_at:target,data_cutoff:cutoff,target_id:'AREA_ACTIVITY',area:'hongdae',value:150,value_scale:1,forecast_class:'MODERATE',confidence:'LOW',model_version:POPULATION_MODEL,proxy_version:'population-midpoint-people-v1',feature_version:'same-weekday-00-14min-v1',source_versions:JSON.stringify({SEOUL_CITYDATA_PPLTN:'population-v1'}),input_hash:await sha256(samples),prediction_hash:id,record_origin:'FORECAST'});
 insert(db,'prediction_inputs',{prediction_id:id,payload:JSON.stringify(samples)});
 if(!missingOutcomeHours.includes(h))insert(db,'outcomes',{id, prediction_id:id,target_id:'AREA_ACTIVITY',event_at:target,available_at:at,collected_at:at,actual_value:160,actual_unit:badOutcome?'wrong_unit':'estimated_people_midpoint',source_id:'SEOUL_CITYDATA_PPLTN',source_version:'population-v1',verification_level:'FAST',quality_status:'VALID'});
 insert(db,'baseline_predictions',{id,prediction_id:id,baseline_id:'SAME_WEEKDAY',value:140,value_scale:1,created_at:cutoff});
 }
}
test('real forecast/input/outcome tables feed health without claiming independent skill',async()=>{
 const {db}=setup();await forecastFixture(db);const rows=await readForecastEvidence(db,at),hongdae=rows.find(r=>r.detail.startsWith('hongdae:'));
 assert.equal(hongdae.state,'BASELINE_NOT_INDEPENDENT');assert.equal(hongdae.performanceClaimAllowed,false);
 assert.deepEqual(hongdae.outcomeCounts,{expected:24,recorded:24});
});
for(const missingOutcomeHours of [[0],Array.from({length:24},(_,h)=>h)])test(`forecast evidence distinguishes ${missingOutcomeHours.length} absent outcomes from an entirely empty day`,async()=>{
 const {db}=setup();await forecastFixture(db,{missingOutcomeHours});
 const row=(await readForecastEvidence(db,at)).find(r=>r.detail.startsWith('hongdae:'));
 assert.equal(row.state,'OUTCOME_MISSING');assert.equal(row.performanceClaimAllowed,false);
 assert.deepEqual(row.outcomeCounts,{expected:24,recorded:24-missingOutcomeHours.length});
 assert.match(row.detail,new RegExp(`recorded outcomes ${24-missingOutcomeHours.length}/24`));
 assert.doesNotMatch(row.detail,/no actual value was recorded/);
});

function diagnosticMeasurement(sourceId,run=null,status='LIVE') {
 return {sourceId,observedAt:at,run,health:{status,last_retrieved_at:at,consecutive_failures:0},
  storedRows:null,storageReadFailed:false,coverage:'UNKNOWN',dataValid:null,storageValid:null,publicValid:null,failureClass:null,detail:'unmeasured'};
}
test('unrecorded transfer and holiday collectors stay unknown without erasing holiday source errors',()=>{
 for(const source of ['INCHEON_TRANSFER_FORECAST','KASI_PUBLIC_HOLIDAYS']) {
  const m=diagnosticMeasurement(source,null,source==='KASI_PUBLIC_HOLIDAYS'?'ERROR':'LIVE');
  if(source==='KASI_PUBLIC_HOLIDAYS'){m.dataValid=false;m.failureClass='HUMAN_REVIEW_REQUIRED';}
  const observation=sourceObservation(m,'collect-production.yml',86400000),verdict=evaluateSource(observation,at);
  assert.equal(verdict.walk.state,'UNKNOWN');assert.match(verdict.walk.trail.at(-1).evidence,/not instrumented/);
  if(source==='KASI_PUBLIC_HOLIDAYS'){assert.match(verdict.walk.trail.at(-1).evidence,/source_health=ERROR/);assert.equal(observation.collectionFailure,'HUMAN_REVIEW_REQUIRED');assert.equal(observation.payloadProof.valid,false);assert.equal(verdict.severity,'ERROR');assert.equal(verdict.failureClass,'HUMAN_REVIEW_REQUIRED');assert.equal(verdict.observedCollectionFailure.state,'HUMAN_REVIEW_REQUIRED');}
  else{assert.equal(verdict.severity,'UNKNOWN');assert.equal(verdict.observedCollectionFailure,undefined);}
 }
 assert.equal(evaluateSource(sourceObservation(diagnosticMeasurement('SEOUL_CITYDATA_PPLTN'),'collect-realtime.yml',900000),at).walk.state,'MISSED_RUN');
});
test('documented facility refresh skips do not prove missed daily runs or a healthy source',()=>{
 const run={status:'SUCCESS',started_at:new Date(Date.parse(at)-2*3600000).toISOString(),finished_at:at,records_read:1,records_written:1};
 const m=diagnosticMeasurement('INCHEON_FACILITY_DIRECTORY',run);
 const obs=sourceObservation(m,'collect-production.yml',86400000);
 assert.equal(evaluateSource(obs,at).walk.state,'UNKNOWN');assert.match(obs.runEvidenceUnavailableReason,/1 days/);
 run.started_at=new Date(Date.parse(at)-6*86400000).toISOString();
 assert.equal(evaluateSource(sourceObservation(m,'collect-production.yml',86400000),at).walk.state,'MISSED_RUN');
 run.started_at=at;run.status='ERROR';
 assert.equal(evaluateSource(sourceObservation(m,'collect-production.yml',86400000),at).walk.state,'EXECUTION_ERROR');
 run.status='SUCCESS';run.started_at=new Date(Date.parse(at)-2*3600000).toISOString();m.health.status='ERROR';
 assert.equal(sourceObservation(m,'collect-production.yml',86400000).runEvidenceUnavailableReason,undefined);
});
for(const [option,state] of [['futureInput','INPUT_NOT_FROZEN'],['badOutcome','OUTCOME_MATCH_FAILED']])test(`forecast evidence rejects ${option}`,async()=>{
 const {db}=setup();await forecastFixture(db,{[option]:true});assert.equal((await readForecastEvidence(db,at)).find(r=>r.detail.startsWith('hongdae:')).state,state);
});
