import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import yaml from 'js-yaml';
const doc=yaml.load(readFileSync('.github/workflows/deploy-cloudflare.yml','utf8'));
test('production requires explicit dispatch, current main and matching approved revision',()=>{
  assert.deepEqual(Object.keys(doc.on),['workflow_dispatch']);
  assert.equal(doc.on.workflow_dispatch.inputs.stage.default,'staging');
  assert.equal(doc.on.workflow_dispatch.inputs.approved_sha.type,'string');
  assert.equal(doc.jobs.deploy.if.trim().replace(/\s+/g,' '),"github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && (inputs.stage == 'staging' || (inputs.stage == 'production' && inputs.approved_sha == github.sha))");
  assert.equal(doc.jobs.verify_a4_cutover.needs,'deploy');
});
test('production checks the exact CI result before checking out any application code',()=>{
 const steps=doc.jobs.deploy.steps;
 const guard=steps[0];
 assert.equal(guard.if,"inputs.stage == 'production'");
 assert.equal(doc.permissions.actions,'read');
 assert.match(guard.run,/set -euo pipefail/);
 assert.match(guard.run,/ci\.yml\/runs\?branch=main&event=push&head_sha=\$GITHUB_SHA&per_page=1/);
 assert.ok(guard.run.includes('test "$result" = "$GITHUB_SHA/completed/success"'));
 assert.equal(steps[1].uses,'actions/checkout@v4');
 assert.ok(steps.some(s=>s.name==='Require current main revision'));
});
