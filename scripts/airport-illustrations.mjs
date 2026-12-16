// Original plan diagrams. The relative piers and forks follow the ICN gate
// clusters in config/airport-gate-positions.v1.json. Dimensions are compressed
// for small screens. The window/bridge marks are ornamental, not gate pins.
import {writeFile} from 'node:fs/promises';

const out = new URL('../public/airport-models/approval-v3/',import.meta.url);
const defs = `<defs>
  <linearGradient id="glass" x2="0" y2="1">
    <stop stop-color="#f9fdff"/><stop offset=".53" stop-color="#d6eaf7"/><stop offset="1" stop-color="#b0d1e8"/>
  </linearGradient>
  <linearGradient id="tint">
    <stop stop-color="#76bbff"/><stop offset=".39" stop-color="#387cca"/>
    <stop offset=".48" stop-color="#235a9c"/><stop offset=".52" stop-color="#235a9c"/>
    <stop offset=".61" stop-color="#249aab"/><stop offset="1" stop-color="#62c9ba"/>
  </linearGradient>
  <pattern id="panes" width="16" height="14" patternUnits="userSpaceOnUse">
    <rect width="16" height="14" fill="#8cbfe0" stroke="#eaf6ff" stroke-width="2"/>
  </pattern>
  <g id="bridge" stroke="#648bb0" stroke-width="2">
    <path d="M-6 3V-24L-16-36L-8-42L6-28V3Z" fill="#d6e6f0"/>
    <rect x="-21" y="-46" width="16" height="15" rx="3" fill="#f8fcff"/>
  </g>
  <path id="jet" d="M0-37Q5-37 5-22L5-11L32 7V13L5 4L4 23L14 30V34L0 31L-14 34V30L-4 23L-5 4L-32 13V7L-5-11L-5-22Q-5-37 0-37Z" fill="#517798" stroke="white" stroke-width="2"/>
</defs>`;
const layouts = {
  T2:{
    axis:'M51 40L160 151Q500 215 840 151L949 40M160 151L113 312M840 151L887 312',
    apron:'M95 19L185 107Q500 172 815 107L905 19M205 178L165 317M795 178L835 317',
    roof:'M397 150Q500 162 603 150L599 235L567 269Q500 284 433 269L401 235Z',
    hub:203, bridges:[[87,80,42],[157,133,20],[126,182,-72],[105,248,-74],[145,281,196],[235,144,10],[305,156,8],[373,164,5],[255,192,188],[347,202,183]],
    jets:[[43,195,99],[302,61,184],[265,305,5]],
  },
  T1:{
    axis:'M53 50Q172 195 309 194Q500 214 691 194Q828 195 947 50M309 194L232 315M691 194L768 315',
    apron:'M94 12Q191 148 309 144Q500 164 691 144Q809 148 906 12M344 221L278 333M656 221L722 333',
    roof:'M388 168Q500 180 612 168L587 284Q500 319 413 284Z',
    hub:229, bridges:[[102,73,46],[135,148,-51],[182,127,27],[207,185,-62],[245,157,15],[319,169,8],[258,228,-58],[248,250,-57],[281,277,211],[348,224,188]],
    jets:[[61,216,52],[303,76,186],[145,291,53]],
  },
  CONCOURSE:{
    axis:'M79 118V256M79 187H921M921 118V256',
    apron:'M135 120H865M135 255H865',
    roof:'M410 146H590L612 185L590 228H410L388 185Z',
    hub:186, bridges:[[57,148,-90],[57,222,-90],[138,164,0],[185,164,0],[229,164,0],[290,164,0],[352,164,0],[148,210,180],[211,210,180],[280,210,180],[348,210,180]],
    jets:[[197,61,180],[338,311,0]],
  },
};
const use=(symbol,[x,y,angle])=>`<use href="#${symbol}" transform="translate(${x} ${y}) rotate(${angle})"/>`;
function diagram(key,placement){
  const {axis,apron,roof,hub,bridges,jets}=layouts[key];
  const stands=bridges.map(p=>use('bridge',p)).join('')+jets.map(p=>use('jet',p)).join('');
  return `<g data-building="${key}" transform="${placement}" stroke-linejoin="round" stroke-linecap="round">
  <path d="${apron}" stroke="#c3d6e6" stroke-width="2" stroke-dasharray="12 10"/>
  <g>${stands}</g><g transform="translate(1000 0) scale(-1 1)">${stands}</g>
  <path d="${axis}" transform="translate(0 8)" stroke="#c8dbe9" stroke-width="67"/>
  <path d="${axis}" stroke="#6d93b4" stroke-width="65"/>
  <path d="${axis}" stroke="#fff" stroke-width="59"/>
  <path d="${axis}" stroke="url(#glass)" stroke-width="51"/>
  <path d="${axis}" stroke="#fff" stroke-width="46" stroke-dasharray="2 26" stroke-linecap="butt"/>
  <path d="${axis}" stroke="url(#tint)" stroke-width="22"/>
  <path d="${axis}" stroke="#fff" stroke-opacity=".6" stroke-width="3"/>
  <path d="${roof}" transform="translate(0 8)" fill="#a6c0d6"/>
  <path d="${roof}" fill="url(#glass)" stroke="#6d93b4" stroke-width="3"/>
  <g transform="translate(500 ${hub})">
    <rect x="-74" y="-33" width="148" height="66" rx="8" fill="url(#panes)" stroke="#fff" stroke-width="6"/>
    <rect x="-31" y="-33" width="62" height="66" rx="5" fill="#2e639b"/>
    <path d="M-17 18V-18H17V18M0-17V17" stroke="#f4faff" stroke-width="4"/>
  </g>
</g>`;
}
const sizes={
  T1:[1575,931,{T1:'translate(87.5 25) scale(1.4 1.05)'}],
  T2:[1784,1073,{T2:'translate(92 20) scale(1.6 1.2)'}],
  CONCOURSE:[1742,704,{CONCOURSE:'translate(71 -25) scale(1.6 .92)'}],
  OVERVIEW_LANDSCAPE:[2400,1300,{T1:'translate(100 135) scale(1 .93)',T2:'translate(1300 135) scale(1 .93)',CONCOURSE:'translate(700 855) scale(1 .85)'}],
  OVERVIEW_MOBILE:[1200,1720,{T1:'translate(100 120) scale(1 .92)',T2:'translate(100 710) scale(1 .94)',CONCOURSE:'translate(100 1340) scale(1 .93)'}],
};
for(const [name,[width,height,diagrams]] of Object.entries(sizes)){
  await writeFile(new URL(name+'.svg',out),`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none">
${defs}
${Object.entries(diagrams).map(([key,placement])=>diagram(key,placement)).join('\n')}
</svg>\n`);
}
