import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const base = new URL('./',import.meta.url);
const read=name=>readFile(new URL(name,base),'utf8');
const output=new URL('../../outputs/analytics/',base);
await mkdir(output,{recursive:true});
const {outputFiles}=await build({entryPoints:[fileURLToPath(new URL('report.mjs',base))],
  bundle:true,format:'iife',write:false,target:'es2020',charset:'utf8'});
const script=outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const template=await read('report.html');
function report(archive) {
  const data=JSON.stringify(archive).replaceAll('<','\\u003c');
  return template.replace('<!--REPORT-->',()=>`<script>window.archives=${data};\n${script}</script>`);
}
// Private archives belong only in the ignored, local HTML. Never build
// account data into the reusable Sheets script or the public site.
const archive=process.argv[2]?JSON.parse(await readFile(process.argv[2],'utf8')):[];
await writeFile(new URL('KORETAIL.html',output),report(archive));
await writeFile(new URL('KORETAIL.gs',output),await read('Code.gs')+
  '\nfunction reportHtml_(){return '+JSON.stringify(report([]))+';}\n');
