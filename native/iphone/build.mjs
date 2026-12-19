// The online UI is the production site. Package its very same React views for a cold offline launch.
import {build} from 'vite';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url)), repo=resolve(root,'../..');
const generated=resolve(root,'generated'), web=resolve(generated,'Web'), icons=resolve(generated,'AppIcon.xcassets');
await mkdir(resolve(web,'worker-preview'),{recursive:true});
await mkdir(resolve(icons,'AppIcon.appiconset'),{recursive:true});
const info={author:'xcode',version:1};
await writeFile(resolve(icons,'Contents.json'), JSON.stringify({info}));
await writeFile(resolve(icons,'AppIcon.appiconset/Contents.json'),JSON.stringify({images:[{filename:'icon.png',idiom:'universal',platform:'ios',size:'1024x1024'}],info}));
await copyFile(resolve(repo,'assets-src/kori/icon-1024.png'),resolve(icons,'AppIcon.appiconset/icon.png'));
// Opening the former file origin allows a one-time local read of the old trial preferences.
await writeFile(resolve(web,'worker-preview/live.html'),'<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">');
// Share the exact same schema validation with the remote document and offline reader.
const device=await build({root,configFile:false,publicDir:false,logLevel:'error',
  build:{write:false,target:'safari16',lib:{entry:resolve(root,'device.js'),formats:['iife'],name:'KoretailDevice'}}});
const script=[device].flat().flatMap(item=>item.output).find(item=>item.type==='chunk'&&item.isEntry);
await writeFile(resolve(web,'device.js'),script.code);
await copyFile(resolve(repo,'native/shift/labels.json'),resolve(web,'labels.json'));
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
// The site's existing system-ui fallback handles ko/en/ja/zh on iPhone.
// Discard only offline web-font declarations before inlining the artwork.
styles=styles.replace(/@font-face\s*\{[^{}]*\}/gi,rule=>rule.includes('/fonts/')?'':rule);
const pattern=/url\(["']?(\/kori-[\w-]+\.webp)(?:\?v=[a-z0-9]+)?["']?\)/g;
const embedded=new Map();
for(const [,path] of styles.matchAll(pattern)){
  if(embedded.has(path))continue;
  const encoded=(await readFile(resolve(repo,'public','.'+path))).toString('base64');
  embedded.set(path,'url(data:image/webp;base64,'+encoded+')');
}
styles=styles.replace(pattern,(_,path)=>embedded.get(path));
for(const name of ['PRETENDARD-OFL-1.1.txt','NOTO-CJK-OFL-1.1.txt','NOTO-SANS-OFL-1.1.txt','famicons-MIT.txt','ionicons-MIT.txt']){
 await copyFile(resolve(repo,'docs/licenses',name),resolve(web,name));
}
if (styles.includes('.woff2')||!styles.includes('.bottom-nav')||!styles.includes('data:image/webp')||!entry) throw Error('Incomplete offline package');
const html='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src \'none\'; connect-src \'none\'"><style>'+styles+'</style><body><div id="root"></div><script>'+entry.code.replace(/<\/script/gi,'<\\/script')+'</script></body></html>';
await writeFile(resolve(web,'offline.html'),html);
console.log('Shared client, inline styles, system fonts, icon and local offline page ready',html.length);
