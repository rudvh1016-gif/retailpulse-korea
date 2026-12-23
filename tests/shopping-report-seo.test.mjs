import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

process.env.RPK_DEPLOYMENT_STAGE = 'production';
process.env.NEXT_PUBLIC_SITE_ORIGIN ??= 'https://koretaildata.com';
const { default: sitemap } = await import('../app/sitemap.ts');
const { siteOrigin } = await import('../app/seo-config.ts');
const html = readFileSync('public/shopping-report/index.html', 'utf8');
const head = html.split('</head>')[0];
const canonical = 'https://koretaildata.com/shopping-report/';
const meta = (name) => [...head.matchAll(/<meta\s+[^>]*>/g)]
  .filter(([tag]) => new RegExp(`(?:name|property)="${name}"`).test(tag))
  .map(([tag]) => tag.match(/content="([^"]*)"/)?.[1]);

test('shopping report HTML identifies one canonical public document', () => {
  const links = [...head.matchAll(/<link\s+[^>]*rel="canonical"[^>]*>/g)];
  assert.equal(links.length, 1);
  assert.equal(links[0][0].match(/href="([^"]*)"/)?.[1], canonical);
  assert.deepEqual(meta('og:url'), [canonical]);
  assert.doesNotMatch(head, /hreflang=/, 'the report has no translated versions');
});

test('shopping report share previews describe its own content using an existing image', () => {
  const title = head.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = meta('description')[0];
  assert.ok(title && description);
  for (const name of ['og:title', 'twitter:title']) assert.deepEqual(meta(name), [title]);
  for (const name of ['og:description', 'twitter:description']) assert.deepEqual(meta(name), [description]);
  assert.deepEqual(meta('og:locale'), ['ko_KR']);
  assert.deepEqual(meta('og:image'), ['https://koretaildata.com/og-kori-20261222.png']);
  assert.deepEqual(meta('og:image:width'), ['1200']);
  assert.deepEqual(meta('og:image:height'), ['600']);
  assert.ok(head.includes('rel="icon" href="/icon-192-20261216.png"'));
  assert.deepEqual(meta('twitter:card'), ['summary']);
  const image = meta('og:image')[0];
  assert.ok(image?.startsWith('https://koretaildata.com/'));
  assert.ok(existsSync(`public${new URL(image).pathname}`));
  assert.deepEqual(meta('twitter:image'), [image]);
});

test('sitemap includes the shopping report once without fake translations or freshness', () => {
  const entries = sitemap().filter(entry => entry.url.includes('/shopping-report'));
  assert.equal(entries.length, 1);
  assert.equal(entries[0].url, `${siteOrigin}/shopping-report/`);
  assert.equal(entries[0].alternates, undefined);
  assert.equal(entries[0].lastModified, undefined);
});

test('report and reader guide identify the same canonical KORETAIL publication', () => {
  const page = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(page.url, canonical);
  assert.equal(page.name, meta('og:title')[0]);
  assert.equal(page.description, meta('description')[0]);
  assert.equal(page.isPartOf['@id'], 'https://koretaildata.com/#website');
  assert.equal(page.isPartOf.name, 'KORETAIL');
  assert.equal(page.isPartOf.alternateName, '코리테일');
  assert.equal(page.publisher['@id'], page.isPartOf.publisher['@id']);
  assert.ok(readFileSync('public/llms.txt', 'utf8').includes('](' + canonical + ')'));
});
