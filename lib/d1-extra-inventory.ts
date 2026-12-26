import { additionalRoles,type AdditionalRole } from './d1-additional-roles';
import { historyStores,verifiedInventory } from './d1-free-reserve';
import { archiveLimit,archiveMargin } from './d1-maintenance-guard';
import { sha256 } from './hash';

type Inventory = ReturnType<typeof verifiedInventory>;
type Entry = Inventory['list'][number];
type Probe = (id:string,role:AdditionalRole)=>Promise<{bytes:number;tables:readonly string[]}>;
type State = 'UNVERIFIED'|'AT_CAPACITY'|'REVIEW_REQUIRED'|'PIN_MISMATCH'|'APPROVED';
const kinds = {
  routes:'RESERVE', official:'TEST', forecast:'A4_TEST_PRIMARY', operations:'A4_TEST_OVERFLOW',transfer:'PROJECT_CATALOG',
} as const;
type Row = {role:AdditionalRole; kind:typeof kinds[AdditionalRole]; state:State;
  listedBytes:number; measuredBytes?:number; tableCount?:number};
type Report = {pin:string|null; states:Row[]; stores:Readonly<Record<AdditionalRole,string>>|null};

// The two exact A4 fixture schemas have dedicated reset lists. No fixture
// table is itself a write target. The only permitted additive table has a
// separate schema and receipt gate in d1-additional-store.
const fixtures = {
  forecast:['a4_pointer','a4_cutover','airport_congestion','collector_runs','source_health'],
  operations:['a4_generation'],
};
function candidate(name:string): AdditionalRole|null {
  if(name==='retailpulse-korea-a4-verification-primary')return 'forecast';
  if(name==='retailpulse-korea-a4-verification-overflow')return 'operations';
  if(!/^(?:retailpulse-korea|koretail)(?:-[a-z0-9][a-z0-9_-]*)?$/i.test(name)
    || /-a4-verification-/i.test(name)
    || /(?:^|[-_])(staging|production|auth|accounts?|users?|personal|members?|analytics|metrics|events|stats|overflow|standby|shard)(?:[-_]|$)/i.test(name))return null;
  if(/(?:^|-)(test|fixture|verification|verify|preview|sandbox)(?:-|$)/i.test(name))return 'official';
  if(/(?:^|-)(archive|history|backup|reserve)(?:-|$)/i.test(name))return 'routes';
  // Only an exact, reviewed pin can authorize an existing project schema.
  return 'transfer';
}

function catalog(role:AdditionalRole,tables:readonly string[]) {
  if(!Array.isArray(tables)||tables.length>32||tables.some(t=>typeof t!=='string'||!t||t.length>255)
    || new Set(tables.map(t=>t.toLowerCase())).size!==tables.length)return null;
  const names=tables.filter(t=>t!=='kt_role_history_v1').sort();
  if(role==='transfer')return names.length>0?names:null;
  const expected=role==='forecast'||role==='operations'?fixtures[role]:[];
  return names.length===expected.length&&expected.every(t=>names.includes(t))?names:null;
}

/** Discovery is read-only. Never use this run's proposed pin as approval.
 * Identity, role or catalog changes invalidate the entire reviewed mapping.
 * Sizes change normally; recheck them every time instead of pinning them. */
export async function inspectAdditionalInventory(inventory:Inventory,primary:string,overflow:string,
  approvedPin:string|undefined|null,probe:Probe):Promise<Report>{
  const states:Row[]=[];
  const blocked:Report={pin:null,states,stores:null};
  // No candidate gets a probe until all previous roles and all five slots
  // are matched uniquely, regardless of API pagination/order or label drift.
  const list=inventory.list.map(({name,uuid,file_size})=>({name,uuid,file_size}));
  if(list.length!==10||new Set(list.map(e=>e.uuid.toLowerCase())).size!==10)return blocked;
  const original=list.filter(e=>e.uuid===primary||e.uuid===overflow||Object.values<string>(historyStores).includes(e.name));
  if(original.length!==5||!original.some(e=>e.uuid===primary&&e.name==='retailpulse-korea-production')
    ||!original.some(e=>e.uuid===overflow&&e.name==='retailpulse-korea-production-overflow'))return blocked;
  const extra=new Map<AdditionalRole,Entry>();
  for(const entry of list){
    if(original.includes(entry))continue;
    const role=candidate(entry.name);
    if(!role||extra.has(role))return blocked;
    extra.set(role,entry);
  }
  if(extra.size!==additionalRoles.length)return blocked;

  const originalIds=original.map(e=>[e.name,e.uuid]).sort(([a],[b])=>a<b?-1:1);
  const bindings=[];
  for(const role of additionalRoles) {
    const entry=extra.get(role)!;
    const row:Row={role,kind:kinds[role],state:'UNVERIFIED',listedBytes:entry.file_size};
    states.push(row);
    try {
      const {bytes,tables}=await probe(entry.uuid,role);
      if(!Number.isSafeInteger(bytes)||bytes<=0)return blocked;
      row.measuredBytes=bytes;
      if(Math.max(row.listedBytes,bytes)+archiveMargin>=archiveLimit){
        row.state='AT_CAPACITY';
        return blocked;
      }
      const names=catalog(role,tables);
      if(!names)return blocked;
      row.tableCount=names.length;
      bindings.push([role,entry.name,entry.uuid,names]);
    } catch { return blocked; }
  }
  const pin=await sha256(['koretail-extra-inventory-v1',originalIds,bindings]);
  const approved=approvedPin===pin;
  for(const row of states)row.state=approved?'APPROVED':approvedPin?'PIN_MISMATCH':'REVIEW_REQUIRED';
  const stores=approved?Object.freeze(Object.fromEntries(additionalRoles.map(role=>[role,extra.get(role)!.uuid])) as Record<AdditionalRole,string>):null;
  // Keep IDs out of the report even if it is serialized wholesale.
  return Object.defineProperty({pin,states,stores},'stores',{enumerable:false});
}
