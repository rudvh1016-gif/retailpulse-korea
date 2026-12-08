import { AsyncLocalStorage } from 'node:async_hooks';
import { kstDayOf, shiftKstDay } from './kst';
import { mergeAirportTravelSnapshot, projectAirportTravelSnapshot, type AirportTravelSnapshot } from './airport-travel-snapshot';

type ReadPublicData = (request: Request) => Promise<Response>;
type SnapshotContext = { request: Request; read: ReadPublicData; waitUntil: (task: Promise<unknown>) => void };
type CachedSnapshot = { checkedAt: number; snapshot: AirportTravelSnapshot };

export const airportTravelRequest = new AsyncLocalStorage<SnapshotContext>();
const recentMs = 60_000;
const retentionSeconds = 7 * 86_400;

async function readJson(read: ReadPublicData, url: URL) {
 let timeout: ReturnType<typeof setTimeout> | undefined;
 try {
  return await Promise.race([
   read(new Request(url)).then(response=>response.ok ? response.json() : null),
   new Promise<null>(resolve => { timeout = setTimeout(()=>resolve(null), 1300); }),
  ]);
 } catch {
  return null;
 } finally {
  clearTimeout(timeout);
 }
}

export async function loadAirportTravelSnapshot(): Promise<{snapshot:AirportTravelSnapshot;asOf:number} | null> {
 const context = airportTravelRequest.getStore();
 if (!context) return null;
 const {request,read,waitUntil} = context;
 const now = Date.now();
 const cache = (globalThis.caches as (CacheStorage & {default?:Cache}) | undefined)?.default;
 const cacheKey = new Request(new URL('/__airport-travel-snapshot-v1', request.url));
 let cached: CachedSnapshot | null = null;
 try {
  const cachedResponse = await cache?.match(cacheKey);
  cached = cachedResponse ? await cachedResponse.json() as CachedSnapshot : null;
 } catch { /* A regional cache miss still allows the bounded stored reads. */ }
 if (cached && now - cached.checkedAt < recentMs) return {snapshot:cached.snapshot,asOf:now};

 const paths = ['/api/live/summary','/api/live/duty-free-exchange','/api/live/airport-passenger-stats'];
 const [summary, exchange, monthly] = await Promise.all(paths.map(path=>readJson(read,new URL(path,request.url))));
 const next = projectAirportTravelSnapshot(summary, exchange, monthly, now);
 let snapshot = mergeAirportTravelSnapshot(cached?.snapshot ?? {}, next);
 // A new region may have no cache when a provider misses its first collection of the day.
 // Recover the prior service date for just the missing daily metrics.
 if (summary && (!snapshot.passengers || !snapshot.flights)) {
  const yesterday = shiftKstDay(kstDayOf(new Date(now).toISOString()), -1);
  const prior = await readJson(read,new URL('/api/live/summary?date='+yesterday,request.url));
  const history = projectAirportTravelSnapshot(prior,null,null,now,yesterday);
  snapshot = mergeAirportTravelSnapshot({passengers:history.passengers,flights:history.flights},snapshot);
 }
 if (cache) {
  const response = Response.json({checkedAt:now,snapshot}, {headers:{'cache-control':'max-age='+retentionSeconds}});
  waitUntil(cache.put(cacheKey,response).catch(()=>undefined));
 }
 return {snapshot,asOf:now};
}
