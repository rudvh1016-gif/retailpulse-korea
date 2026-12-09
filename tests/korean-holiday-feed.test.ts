import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {koreanHolidayMonths,isPublicCollectionSource} from '../lib/korean-holiday-feed';

test('annual holidays replace stale KASI months, with truthful calendar provenance and cross-year coverage',()=>{
  const [dec,jan]=koreanHolidayMonths('2026-12-25',[{month:'2026-12',payload:'[]',retrievedAt:'2026-02-01T00:00:00Z'}]);
  assert.deepEqual(dec.days,[{date:'2026-12-25',name:'성탄절'}]);
  assert.deepEqual(jan.days,[{date:'2027-01-01',name:'신정'}]);
  assert.equal(dec.retrievedAt,null);
  assert.equal(dec.source,'KASA_ANNUAL');
  assert.equal(jan.verifiedOn,'2026-10-21');
});
test('covered empty month is distinct from an unpublished future month; legacy history is preserved',()=>{
  assert.deepEqual(koreanHolidayMonths('2026-11-01',[])[0].days,[]);
  assert.deepEqual(koreanHolidayMonths('2027-12-25',[]).map(row=>row.month),['2027-12']);
  assert.deepEqual(koreanHolidayMonths('2028-01-01',[{month:'2028-01',payload:'[]',retrievedAt:'2026-12-01'}]),[]);
  const legacy=koreanHolidayMonths('2025-12-01',[{month:'2025-12',payload:'[{"date":"2025-12-25","name":"성탄절"}]',retrievedAt:'2025-11-16T00:00:00Z'}]);
  assert.equal(legacy[0].source,'KASI_ARCHIVE');
  assert.equal(legacy[0].retrievedAt,'2025-11-16T00:00:00Z');
  assert.equal(legacy[1].source,'KASA_ANNUAL');
});
test('only retired KASI is omitted from current public health, and both collectors stop calling it',()=>{
  const rows=[{sourceId:'KASI_PUBLIC_HOLIDAYS',status:'ERROR'},{sourceId:'INCHEON_PASSENGER_FORECAST',status:'ERROR'},{sourceId:'INCHEON_TRANSFER_FORECAST',status:'LIVE'}];
  assert.deepEqual(rows.filter(isPublicCollectionSource),rows.slice(1));
  for(const file of ['collect-production.ts','import-oneshot.ts'])assert.doesNotMatch(readFileSync(new URL('../scripts/'+file,import.meta.url),'utf8'),/\bcollectHolidays\s*\(/);
});
