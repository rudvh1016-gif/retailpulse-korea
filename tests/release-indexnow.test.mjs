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
  const pages = { ...live, ...overrides }, posts = [], reads = [], waits = [], messages = [];
  const options = { sleep: async ms => waits.push(ms), report: line => messages.push(line) };
  async function request(url, init = {}) {
    assert.equal(init.redirect, 'error');
    if (init.method === 'POST') {
      posts.push([String(url), JSON.parse(init.body)]);
      if (status instanceof Error) throw status;
      return new Response(null, { status });
    }
    const path = new URL(url).pathname;
    assert.equal(new URL(url).origin, origin);
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(init.cache, 'no-store');
    assert.equal(new Headers(init.headers).get('accept-encoding'), 'identity');
    reads.push(path);
    if (Array.isArray(pages[path])) {
      const next = pages[path].shift();
      if (next instanceof Error) throw next;
      return next ?? new Response(live[path]);
    }
    return new Response(pages[path], { status: pages[path] == null ? 404 : 200 });
  }
  return { request, options, posts, reads, waits, messages };
}

test('one batch uses the official endpoint and reports its status without retrying', async () => {
  for (const status of [200, 202, 429]) {
    const site = mockSite({}, status);
    assert.equal(await submitRelease(release, site.request, site.options), status);
    assert.deepEqual(site.waits, []);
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
    await assert.rejects(submitRelease(release, site.request, site.options));
    assert.deepEqual(site.posts, []);
  }
});

test('stale Worker then missing asset rechecks the deployment before the single POST', async () => {
  const site = mockSite({
    '/api/build': [Response.json({ sha: 'c'.repeat(40), dirty: false })],
    [`/${key}.txt`]: [new Response('unavailable', { status: 404 })],
  });
  assert.equal(await submitRelease(release, site.request, site.options), 200);
  assert.deepEqual(site.waits, [3000, 7000]);
  assert.equal(site.reads.filter(path => path === '/api/build').length, 3);
  assert.equal(site.posts.length, 1);
  const output = site.messages.join(' ');
  assert.match(output, /build.*revision.*proof.*404.*sitemap.*POST/i);
  assert.doesNotMatch(output, new RegExp(key + '|https:|unavailable'));
});

test('preflight failures are bounded, sanitized and respect rate limits', async () => {
  for (const [status, attempts] of [[403, 1], [429, 1], [502, 3]]) {
    const site = mockSite({ '/sitemap.xml': Array.from({ length: 3 }, () => new Response(key, { status })) });
    await assert.rejects(submitRelease(release, site.request, site.options), new RegExp('sitemap.*' + status));
    assert.equal(site.waits.length, attempts - 1);
    assert.equal(site.posts.length, 0);
    assert.ok(!site.messages.join('').includes(key));
  }
  const backoff = new Response(null, { status: 503, headers: { 'Retry-After': '120' } });
  const site = mockSite({ '/api/build': [backoff] });
  await assert.rejects(submitRelease(release, site.request, site.options), /build HTTP 503.*No POST/);
  assert.deepEqual(site.waits, []);
  assert.deepEqual(site.posts, []);
});

test('a body read failure can recover without logging response or error content', async () => {
  const broken = new Response(new ReadableStream({ start(controller) { controller.error(new Error(key)); } }));
  const site = mockSite({ '/sitemap.xml': [broken] });
  assert.equal(await submitRelease(release, site.request, site.options), 200);
  assert.deepEqual(site.waits, [3000]);
  assert.equal(site.posts.length, 1);
  assert.match(site.messages.join(' '), /sitemap body read failed/);
  assert.ok(!site.messages.join('').includes(key));
});

test('a transient GET may recover, an ambiguous POST failure is never replayed or logged raw', async () => {
  const failure = new Error('transport ' + key);
  const site = mockSite({ [`/${key}.txt`]: [failure] }, failure);
  await assert.rejects(submitRelease(release, site.request, site.options), err =>
    /POST.*unconfirmed/i.test(err.message) && !err.message.includes(key));
  assert.deepEqual(site.waits, [3000]);
  assert.equal(site.posts.length, 1);
  assert.ok(!site.messages.join('').includes(key));
});
