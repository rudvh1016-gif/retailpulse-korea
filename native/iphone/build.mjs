// The online UI is the production site. Package its very same React views for a cold offline launch.
import {build} from 'vite';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {tsImport} from 'tsx/esm/api';
import {offlinePrivacyText} from './privacy-text.mjs';
const root=fileURLToPath(new URL('.',import.meta.url)), repo=resolve(root,'../..');
const generated=resolve(root,'generated'), web=resolve(generated,'Web'), icons=resolve(generated,'AppIcon.xcassets');
await mkdir(resolve(web,'worker-preview'),{recursive:true});
// The operator and mailbox are the public contacts on /privacy/iphone.
// Render locally from the same version as this app, without a remote fetch.
const {serviceDocument}=await tsImport('../../lib/service-documents.ts',import.meta.url);
const policy=await serviceDocument('iphone-privacy',null,'gaeo1016@gmail.com','이경호');
await writeFile(resolve(web,'privacy.txt'),offlinePrivacyText(await policy.text()));
await mkdir(resolve(icons,'AppIcon.appiconset'),{recursive:true});
const info={author:'xcode',version:1};
await writeFile(resolve(icons,'Contents.json'), JSON.stringify({info}));
await writeFile(resolve(icons,'AppIcon.appiconset/Contents.json'),JSON.stringify({images:[{filename:'icon.png',idiom:'universal',platform:'ios',size:'1024x1024'}],info}));
await copyFile(resolve(repo,'assets-src/kori/icon-1024.png'),resolve(icons,'AppIcon.appiconset/icon.png'));
// Opening the former file origin allows a one-time local read of the old trial preferences.
await writeFile(resolve(web,'worker-preview/live.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
// Bundle the same summary validator used by the live reader and offline view.
// WebKit injects this script at document start, before any modules are loaded.
const device=await build({
 root,configFile:false,publicDir:false,logLevel:'error',
 build:{write:false,target:'safari16',lib:{entry:resolve(root,'device.js'),formats:['iife'],name:'KoretailDevice'}}
});
const deviceEntry=[device].flat().flatMap(x=>x.output).find(x=>x.type==='chunk'&&x.isEntry);
if(!deviceEntry)throw Error('Incomplete device script');
await writeFile(resolve(web,'device.js'),deviceEntry.code);
const css=[...(await readFile(resolve(repo,'app/layout.tsx'),'utf8')).matchAll(/import\s+["'](.+?\.css)["']/g)].map(m=>'import '+JSON.stringify(resolve(repo,'app',m[1]))+';').join('\n');
const result=await build({
  root,configFile:false,publicDir:false,logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_SITE_ORIGIN':'"https://koretaildata.com"','process.env':'{}'},
  resolve:{alias:Object.fromEntries(['dynamic','link','image','navigation'].map(n=>['next/'+n,resolve(root,n==='dynamic'?'dynamic.jsx':'navigation.jsx')]))},
  plugins:[{name:'shared-koretail-css',resolveId:id=>id==='shell.css'?'\0shell-styles':null,load:id=>id==='\0shell-styles'?css:null}],
  build:{write:false,target:'safari16',cssCodeSplit:false,lib:{entry:resolve(root,'offline.jsx'),formats:['iife'],name:'KoretailOffline'}}
});
const output=[result].flat().flatMap(x=>x.output);
const entry=output.find(x=>x.type==='chunk' && x.isEntry);
let styles=output.find(x=>x.fileName.endsWith('.css')).source;
const pattern=/url\(["']?(\/(?:fonts\/[\w./-]+\.woff2|kori-[\w-]+\.webp))(?:\?v=[a-z0-9]+)?["']?\)/g;
const embedded=new Map();
for(const [,path] of styles.matchAll(pattern)){
  if(embedded.has(path))continue;
  const encoded=(await readFile(resolve(repo,'public','.'+path))).toString('base64');
  embedded.set(path,'url(data:'+(path.endsWith('woff2')?'font/woff2':'image/webp')+';base64,'+encoded+')');
}
styles=styles.replace(pattern,(_,path)=>embedded.get(path));
for(const name of ['PRETENDARD-OFL-1.1.txt','NOTO-CJK-OFL-1.1.txt','NOTO-SANS-OFL-1.1.txt','famicons-MIT.txt','ionicons-MIT.txt']){
 await copyFile(resolve(repo,'docs/licenses',name),resolve(web,name));
}
for(const packageName of ['react','react-dom','scheduler','tailwindcss']){
 await copyFile(resolve(repo,'node_modules',packageName,'LICENSE'),resolve(web,packageName+'-LICENSE.txt'));
}
await copyFile(resolve(repo,'public/images/airport-flags/LICENSE.flag-icons'),resolve(web,'flag-icons-LICENSE.txt'));
if (!styles.includes('.bottom-nav')||!styles.includes('data:image/webp')||!entry) throw Error('Incomplete offline package');
const html='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; connect-src \'none\'"><style>'+styles+'</style><body><div id="root"></div><script>'+entry.code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
await writeFile(resolve(web,'offline.html'),html);
console.log('Shared client, inline styles, fonts, icon and local offline page ready',html.length);
