import {sha256} from './hash';

type Member={facilityId:string;terminal:string|null;sourceHash:string};
const source='INCHEON_FACILITY_MEMBERSHIP';
const key=(stamp:string)=>'facility-membership:'+stamp;
const digest=(rows:Member[])=>sha256(rows.map(r=>[r.facilityId,r.terminal,r.sourceHash]));

// A compact receipt, independent of row update times. It rotates with the
// existing collector history. Never rewrite unchanged facilities or remove old ones.
export async function recordMembership(db:D1Database,stamp:string,rows:Member[]){
  const ids=rows.map(r=>r.facilityId);
  if(!ids.length||ids.length>3000||new Set(ids).size!==ids.length||ids.some(id=>!id||id.length>64))throw Error('invalid facility membership');
  const detail=JSON.stringify({ids,digest:await digest(rows)});
  const result=await db.prepare(`INSERT INTO collector_runs
    (run_id,source_id,started_at,finished_at,status,records_read,records_written,detail)
    VALUES(?,?,?,?,'SUCCESS',?,0,?)`).bind(key(stamp),source,stamp,new Date().toISOString(),ids.length,detail).run();
  if(result.success===false)throw Error('facility receipt unavailable');
}

export async function readMembership(db:D1Database,stamp:string,expected:number,sourceId:string,version:string){
  const receipt=await db.prepare(`SELECT detail FROM collector_runs WHERE run_id=? AND source_id=?
    AND started_at=? AND status='SUCCESS' AND records_read=?`).bind(key(stamp),source,stamp,expected).first<{detail:string}>();
  if(!receipt)return null;
  const parsed=JSON.parse(receipt.detail);
  const ids:unknown=parsed?.ids;
  if(!Array.isArray(ids)||ids.length!==expected||ids.length>3000||new Set(ids).size!==expected||
    ids.some(id=>typeof id!=='string'||!id||id.length>64))throw Error('invalid facility receipt');
  const stored=await db.prepare(`SELECT f.facility_id AS facilityId,f.terminal,f.source_hash AS sourceHash
    FROM json_each(?) AS active JOIN airport_facility AS f ON f.facility_id=active.value
    WHERE f.source_id=? AND f.schema_version=? ORDER BY active.key`)
    .bind(JSON.stringify(ids),sourceId,version).all<Member>();
  if(!stored.success||stored.results?.length!==expected||await digest(stored.results)!==parsed.digest)
    throw Error('facility receipt mismatch');
  return stored.results;
}
