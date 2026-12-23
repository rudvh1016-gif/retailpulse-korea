// Set the palette before the first visible node, including on installed launches.
export const appearanceScript=`(()=>{
 const key='koretail:appearance:v1',root=document.documentElement,media=matchMedia('(prefers-color-scheme: dark)');
 function apply(value){
  const mode=value==='system'||value==='dark'?value:'light';
  const theme=mode==='system'?(media.matches?'dark':'light'):mode;
  root.dataset.appearance=mode;
  root.dataset.theme=theme;
  const bar=document.querySelector('meta[name="theme-color"]');
  if(bar)bar.content=theme==='dark'?'#192230':'#ffffff';
 }
 function read(){try{apply(localStorage.getItem(key))}catch{apply('light')}}
 read();
 media.addEventListener('change',()=>apply(root.dataset.appearance));
 window.addEventListener('storage',e=>{if(e.key===key||!e.key)read()});
 window.addEventListener('kt-appearance',e=>{
  apply(e.detail);
  try{localStorage.setItem(key,root.dataset.appearance)}catch{}
 });
})()`;
