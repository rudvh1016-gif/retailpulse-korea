import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
const read = path => readFile(new URL("../"+path,import.meta.url),"utf8");
test("iPhone install enters a minimal dedicated document rather than trapping scrolling in a modal",async()=>{
 const source=await read("app/install-app.tsx");
 assert.match(source,/if \(platform === "ios" && !installed\) \{\s*window\.location\.assign\(\x60\/install\/\$\{lang\}\.html\x60\);\s*return;/);
 const manifest=JSON.parse(await read("public/manifest-20261216.webmanifest"));
 assert.equal(manifest.start_url,"/ko"); assert.equal(manifest.display,"standalone");
 for(const locale of ["ko","en","zh","ja"]){
  const page=await read("public/install/"+locale+".html");
  assert.match(page,/name="robots" content="noindex, follow"/);
  assert.match(page,/href="\/manifest-20261216.webmanifest"/);
  assert.ok(page.includes('data-home="/'+locale+'"'));
  assert.equal((page.match(/<li>/g)||[]).length,3);
  assert.ok(page.includes('href="/'+locale+'"'));
  assert.doesNotMatch(page,/role="dialog"|<dialog|overflow\s*:\s*hidden|navigator\.share/);
 }
 const js=await read("public/install/standalone.js");
 assert.match(js,/navigator\.standalone === true/);
 assert.match(js,/location\.replace/);
});
test("Korean install instructions cover compact Safari, hidden toolbar, and web app toggle",async()=>{
 const page=await read("public/install/ko.html");
 for(const word of ["페이지 메뉴","공유","홈 화면에 추가","동작 편집","웹 앱으로 열기","빈 부분","설치하지 않고 계속 이용"]) assert.ok(page.includes(word),word);
 assert.doesNotMatch(page,/맨 아래 가운데|설정 앱/);
});
