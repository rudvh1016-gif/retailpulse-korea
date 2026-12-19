import test from 'node:test';
import assert from 'node:assert/strict';
import { releasePages, submitRelease } from '../scripts/release-indexnow.mjs';

const origin = 'https://koretaildata.com';
const env = {
  GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_run', GITHUB_REF: 'refs/heads/main',
  GITHUB_RUN_ATTEMPT: '1', RPK_DEPLOYMENT_STAGE: 'production', NEXT_PUBLIC_SITE_ORIGIN: origin,
};
const sha = 'a'.repeat(40);
const paths = ['/ko', '/ko/airport-guides/departure-wait', '/service-guide'];
const revision = (line) => `${sha}\n${line}\n`;

test('only the first production workflow run on main can notify IndexNow', () => {
  const log = revision([...paths, '/ko'].join(' '));
  assert.deepEqual(releasePages(env, log), { sha, paths });
  for (const [field, value] of Object.entries({
    GITHUB_ACTIONS: 'false', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/preview',
    GITHUB_RUN_ATTEMPT: '2', RPK_DEPLOYMENT_STAGE: 'staging', NEXT_PUBLIC_SITE_ORIGIN: 'https://example.org',
  })) {
    assert.equal(releasePages({ ...env, [field]: value }, log), null, field);
    assert.equal(releasePages({ ...env, [field]: undefined }, log), null, field);
  }
});

test('one explicit trailer allows up to ten public paths and rejects the whole batch on bad input', () => {
  const ten = Array.from({ length: 10 }, (_, i) => '/ko/guide-' + i);
  assert.deepEqual(releasePages(env, revision(ten.join(' '))), { sha, paths: ten });
  assert.equal(releasePages(env, revision('')), null);
  assert.equal(releasePages(env, revision('/ko\n/service-guide')), null);
  assert.equal(releasePages(env, 'invalid-sha\n/ko\n'), null);
  for (const invalid of [
    ten.join(' '), 'https://example.org/ko', origin + '/ko', '//example.org', '/api/build', '/en',
    '/ko/../api', '/ko/about?tracking=1', '/ko#top', '/ko/%2e%2e/api', '/service-guide.html',
  ]) {
    assert.equal(releasePages(env, revision('/ko ' + invalid)), null, invalid);
  }
});

const key = 'b'.repeat(32);
const release = { sha, paths, key };
const live = {
  '/api/build': JSON.stringify({ sha, dirty: false }),
  [`/${key}.txt`]: key,
  '/sitemap.xml': `<urlset>${paths.map(path => `<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>`,
};

function mockSite(overrides, status = 200) {
  const pages = { ...live, ...overrides }, posts = [];
  async function request(url, init = {}) {
    assert.equal(init.redirect, 'error');
    if (init.method === 'POST') {
      posts.push([String(url), JSON.parse(init.body)]);
      return new Response(null, { status });
    }
    const path = new URL(url).pathname;
    assert.equal(new URL(url).origin, origin);
    assert.equal(init.method ?? 'GET', 'GET');
    return new Response(pages[path], { status: pages[path] == null ? 404 : 200 });
  }
  return { request, posts };
}

test('one batch uses the official endpoint and reports its status without retrying', async () => {
  for (const status of [200, 202, 429]) {
    const site = mockSite({}, status);
    assert.equal(await submitRelease(release, site.request), status);
    assert.deepEqual(site.posts, [['https://api.indexnow.org/indexnow', {
      host: 'koretaildata.com', key, urlList: paths.map(path => origin + path),
    }]]);
  }
});

test('missing or mismatched production evidence prevents submission', async () => {
  for (const override of [
    { '/api/build': JSON.stringify({ sha: 'c'.repeat(40), dirty: false }) },
    { '/api/build': JSON.stringify({ sha, dirty: true }) }, { '/api/build': JSON.stringify({ sha }) },
    { [`/${key}.txt`]: 'wrong' },
    { '/sitemap.xml': live['/sitemap.xml'].replace('/ko</loc>', '/ko/about</loc>') },
    ...Object.keys(live).map(path => ({ [path]: null })),
  ]) {
    const site = mockSite(override);
    await assert.rejects(submitRelease(release, site.request));
    assert.deepEqual(site.posts, []);
  }
});
