// One-off release asset generator. The production build uses committed icons.
// Run node scripts/build-app-icons.mjs from the repository root with sharp installed.
import {readFile, writeFile} from 'node:fs/promises';
import sharp from 'sharp';

const version = '20261213b';
const mark = await readFile('public/kori.svg');
const plush = await readFile('assets-src/kori/hood.png');
await sharp(plush).resize(480).webp({quality:92,alphaQuality:95}).toFile("public/kori-welcome.webp");
async function render(size, scale = 1) {
  const side = Math.round(size * scale);
  const offset = Math.floor((size - side) / 2);
  // Keep face details legible in 16-48 px favicons. iOS masks its own corners.
  const source = size <= 128 ? mark : plush;
  return sharp(source, {density: 600}).resize(side, side)
    .extend({top:offset, left:offset, bottom:size-side-offset, right:size-side-offset, background:'#fff'})
    .flatten({background:'#fff'}).removeAlpha().png({compressionLevel:9}).toBuffer();
}

async function publish(name, data) {
  await writeFile('public/' + name, data);
  await writeFile('public/' + name.replace('.', '-' + version + '.'), data);
}
for (const [name, size, scale] of [
  ['apple-touch-icon',180,.846],['icon-192',192,.846],['icon-512',512,.846],['icon-maskable-512',512,.702],
]) await publish(name + '.png', await render(size, scale));
await writeFile('assets-src/kori/icon-1024.png', await render(1024,.846));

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
