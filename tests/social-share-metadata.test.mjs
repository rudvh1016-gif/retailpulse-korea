import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { buildMetadata, pageDescription, pageTitle, seoLocales, socialImage, shareDescription } from "../app/seo-config.ts";

test("approved shared card is absolute, versioned and serves the approved single Kori PNG", async () => {
  const url = new URL(socialImage.url);
  assert.match(url.protocol, /^https?:$/);
  assert.equal(url.pathname, "/kori-share-20261220.png");
  assert.equal(socialImage.width, 1024);
  assert.equal(socialImage.height, 512);
  assert.equal(socialImage.type, "image/png");
  assert.equal(socialImage.alt, "KORETAIL");

  const image = await readFile(new URL("../public/kori-share-20261220.png", import.meta.url));
  assert.ok(image.length > 30_000 && image.length < 250_000);
  assert.equal(image.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(image.readUInt32BE(16), socialImage.width);
  assert.equal(image.readUInt32BE(20), socialImage.height);
});

test("all locale cards show the brand and owner-approved service description while preserving page SEO", () => {
  for (const locale of seoLocales) {
    for (const slug of [undefined, "airport", "myeongdong", "business", "tourism-desk"]) {
      const metadata = buildMetadata(locale, slug);
      assert.equal(metadata.title, pageTitle(locale, slug));
      assert.equal(metadata.description, pageDescription(locale, slug));
      assert.equal(metadata.openGraph.title, "KORETAIL");
      assert.equal(metadata.openGraph.siteName, locale === "ko" ? "코리테일 KORETAIL" : "KORETAIL");
      assert.equal(metadata.openGraph.description, locale === "en" ? pageDescription("en") : shareDescription);
      assert.equal(metadata.openGraph.images[0].url, socialImage.url);
      assert.equal(metadata.twitter.card, "summary_large_image");
      assert.equal(metadata.twitter.title, "KORETAIL");
      assert.equal(metadata.twitter.description, metadata.openGraph.description);
      assert.equal(metadata.twitter.images[0], socialImage.url);
      assert.match(String(metadata.alternates.canonical), /^\//);
    }
  }
});

