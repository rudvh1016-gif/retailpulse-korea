// One-off release asset generator. The production build uses committed icons.
// Run node scripts/build-app-icons.mjs from the repository root with sharp installed.
import {readFile, writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const version = '20261216';
const clear = {r:0, g:0, b:0, alpha:0};
const source = await sharp('assets-src/kori/flight.png').trim({threshold:22}).png().toBuffer();
const mark = (side) => sharp(source).resize(side, side, {fit:'contain', background:clear});
for (const [name,side] of [['mark',144], ['welcome',480]]) {
  await mark(side).webp({quality:92, alphaQuality:95}).toFile(`public/kori-${name}-${version}.webp`);
}

// Retain the approved wordmark, caption and brown companion on the share card.
const wordmark = await sharp('public/og-kori-20261213.jpg').extract({left:0,top:368,width:1200,height:262}).png().toBuffer();
const friend = await sharp('assets-src/kori/kori.png').trim({threshold:22}).resize(196).png().toBuffer();
await sharp({create:{width:1200,height:630,channels:3,background:'#f5f9fc'}})
  .composite([{input:wordmark,top:368,left:0},{input:await mark(277).png().toBuffer(),left:381,top:89},{input:friend,left:629,top:192}])
  .jpeg({quality:94}).toFile(`public/og-kori-${version}.jpg`);

async function render(size, scale = 1) {
  const side = Math.round(size * scale);
  const face = await mark(side).png().toBuffer();
  return sharp({create:{width:size,height:size,channels:3,background:'#fff'}})
    .composite([{input:face}]).removeAlpha().png({compressionLevel:9}).toBuffer();
}

async function publish(name, data) {
  await writeFile('public/' + name, data);
  await writeFile('public/' + name.replace('.', '-' + version + '.'), data);
}
for (const [name, size, scale] of [
  ['apple-touch-icon',180,.805],['icon-192',192,.805],['icon-512',512,.805],['icon-maskable-512',512,.697],
]) await publish(name + '.png', await render(size, scale));
await writeFile('assets-src/kori/icon-1024.png', await render(1024,.805));

const sizes = [16,32,48];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1,2);
header.writeUInt16LE(sizes.length,4);
const frames = [];
let offset = header.length;
for (const [i,size] of sizes.entries()) {
  const png = await render(size);
  const at = 6 + i * 16;
  header[at] = header[at+1] = size;
  header.writeUInt16LE(1,at+4);
  header.writeUInt16LE(24,at+6);
  header.writeUInt32LE(png.length,at+8);
  header.writeUInt32LE(offset,at+12);
  frames.push(png);
  offset += png.length;
}
await publish('favicon.ico',Buffer.concat([header,...frames]));
const raster = (await render(128)).toString('base64');
await publish('favicon.svg','<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><image width="128" height="128" href="data:image/png;base64,'+raster+'"/></svg>\n');
const manifest = JSON.parse(await readFile('public/manifest.webmanifest','utf8'));
manifest.description = '인천공항 여객 예고, 출국장 대기 현황과 항공편을 한눈에 확인하세요.';
for (const icon of manifest.icons) icon.src = icon.src.replace(/-\d{8}[a-z]?\./,'-' + version + '.');
await publish('manifest.webmanifest', JSON.stringify(manifest,null,2)+'\n');
