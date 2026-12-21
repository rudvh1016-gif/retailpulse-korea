import tailwind from '@tailwindcss/postcss';

// Map legacy literal colours once at build time. Keep original light values as
// fallbacks. No stylesheet traversal, second CSS download or image inversion.
function themed(literal,prop){
 const fg=prop==='color'||prop==='fill'||prop==='stroke';
 const rule=/border|outline|divider|line$/.test(prop);
 let hex=literal.slice(1).toLowerCase();
 if(hex.length<=4)hex=[...hex].map(c=>c+c).join('');
 if(hex.length===8){
  if(hex.startsWith('ffffff')&&parseInt(hex.slice(6),16)>170&&!fg)return 'glass';
  return;
 }
 const [r,g,b]=hex.match(/../g).map(n=>parseInt(n,16));
 const high=Math.max(r,g,b),low=Math.min(r,g,b);
 if(low>=215||low>=155&&high>=226&&!fg){
  if(fg)return; // white labels on filled controls
  if(rule)return 'rule';
  if(high-low>12)return b>r&&b>=g?'sky':g>r?'mint':b>g?'rose':'sand';
  return low>=252?'surface':low>=240?'page':'fill';
 }
 if(rule)return;
 if(high-low>46){
  if(!fg&&!prop.startsWith('--'))return;
  if(b>=r&&b>=g)return 'link';
  if(r>g)return g>b+48?'amber':'red';
  return 'green';
 }
 if(fg||prop.startsWith('--'))return high<=100?'text':'dim';
}
const palette={
 postcssPlugin:'koretail-palette',
 OnceExit(root){
  // Share each surface token within the chunk. Preserve the native glass
  // controls whose opacity and backdrop filter are defined as one material.
  const surfaces=new Map();
  root.walkDecls(d=>{
   const file=d.source?.input.file?.replaceAll('\\','/')||'';
   if(!file.includes('/app/')||/\/(appearance|close-window|commute|home-checkpoint-waits)\.css$/.test(file))return;
   if(!/^(--|color$|background|border|fill$|stroke$|outline)/.test(d.prop)||d.value.includes('url('))return;
   const background=d.prop.startsWith('background');
   if(background&&d.parent.nodes.some(node=>node.prop==='backdrop-filter'))return;
   if(background)d.value=d.value.replace(/var\(--(?:k-|kt-)?blue\)/g,x=>'var(--kt-action,'+x+')');
   if(d.value==='white'||d.value==='black')d.value=d.value==='white'?'#fff':'#000';
   d.value=d.value.replace(/#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})\b/gi,lit=>{
    const role=themed(lit,d.prop);
    if(!role)return lit;
    const token='var(--kt-'+role+','+lit+')';
    if(!background)return token;
    const prop='--kt-paint-'+lit.slice(1).toLowerCase();
    surfaces.set(prop,token);
    return 'var('+prop+')';
   }).replace(/rgba?\(255[, ]+\s*255[, ]+\s*255\s*[,/]\s*0?\.[789]\d*\)/gi,x=>'var(--kt-glass,'+x+')');
  });
  if(surfaces.size)root.append({selector:':root',source:root.source,nodes:Array.from(surfaces,([prop,value])=>({prop,value,source:root.source}))});
 },
};
const config={plugins:[tailwind(),palette]};
export default config;
