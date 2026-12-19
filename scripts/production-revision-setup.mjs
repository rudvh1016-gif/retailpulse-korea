import {setTimeout as pause} from 'node:timers/promises';
import fs from 'node:fs';import path from 'node:path';
import {inspectPublicRevision,isRevision} from '../lib/deployment-verification.mjs';

export function expectedRevision(){
 const value=process.env.KORETAIL_EXPECTED_BUILD_SHA??JSON.parse(fs.readFileSync('deployment-revision.json','utf8')).sha;
 if(!isRevision(value))throw Error('Deployment artifact does not contain a full Git SHA.');
 return value;
}
// The deployment writes its revision file immediately after upload. Allow the
// edge to settle while Chromium installs. Keep both strict reads single-shot.
export function revisionDelay(env,recordedAt,now){
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_WORKFLOW!=='Deploy Cloudflare')return 0;
 return Math.ceil(Math.max(0,60_000-Math.max(0,now-recordedAt)));
}

export default async function revisionSetup(){
 const expected=expectedRevision(),origin=process.env.PLAYWRIGHT_BASE_URL??'https://koretaildata.com';
 const inspect=async phase=>{const result=await inspectPublicRevision(origin,expected);fs.mkdirSync('production-visual-results',{recursive:true});fs.writeFileSync(path.join('production-visual-results',`revision-${phase}.json`),JSON.stringify(result,null,2));console.log(`PUBLIC_REVISION ${phase}: ${expected}; operational evidence ${result.operation.state}; full recovery not inferred.`);};
 if(fs.existsSync('deployment-revision.json')){
  const delay=revisionDelay(process.env,fs.statSync('deployment-revision.json').mtimeMs,Date.now());
  if(delay>0)await pause(delay);
 }
 await inspect('before');
 // A deployment changing during the screen suite invalidates the comparison.
 return async()=>inspect('after');
}
