import {parsePeriod} from '../../../../lib/t2-period';
import { getDb } from '../../../../db';
import { CONTENT_API_ROBOTS_TAG } from '../../../../lib/crawl-policy';
import { closeClock, comparisonClock } from '../../../../lib/airport-close';
import {closePair} from '../../../../lib/close-window';
import {kstDayOf,shiftKstDay} from '../../../../lib/kst';
import { readIntegration, cachedMonthHours, createCloseReader } from '../../../../lib/airport-close-read';

export const dynamic = 'force-dynamic';

const read = createCloseReader();
const readComparison = createCloseReader(true);

export async function GET(request: Request) {
  const now = new Date();
  const query=new URL(request.url).searchParams;
  const current=query.get('basis')==='today';
  const { day, waiting, keys, next } = (current?comparisonClock:closeClock)(now.toISOString());
  const headers = { 'x-robots-tag': CONTENT_API_ROBOTS_TAG, 'cache-control': 'no-store' };
  try {
    if(query.get('view')==='t2-integration'){
      const today=kstDayOf(now.toISOString()),raw=query.get('period');
      const period=raw===null?undefined:parsePeriod(raw,today);
      if(period===null)return Response.json({status:'INVALID_SELECTION'},{status:400,headers});
      const reply=await readIntegration((await getDb()).$client,today,request.url,period);
      if(!reply)return Response.json({status:'UNAVAILABLE'},{status:400,headers});
      return Response.json(reply,{headers:{...headers,'cache-control':'private, max-age=300, must-revalidate'}});
    }
    if(query.get('view')==='month-hours'){
      const today=kstDayOf(now.toISOString()),month=query.get('month')??'';
      const ends=closePair(today,month);
      if(!ends||month<shiftKstDay(today,-100).slice(0,7))return Response.json({status:'INVALID_SELECTION'},{status:400,headers});
      const days=await Promise.all(ends.map(end=>cachedMonthHours(end,request.url,async()=>(await getDb()).$client)));
      return Response.json({day:ends[0],days},{headers:{...headers,'cache-control':'private, max-age=300, must-revalidate'}});
    }
    const forecast = query.get('view') === 'hours';
    if (waiting) return Response.json({ day, waiting: true, days: [] }, { headers });
    const { result, expires } = await (current?readComparison:read)(
      forecast ? 'hours' : 'brief',
      keys,
      next,
      async () => (await getDb()).$client,
    );
    if (Date.now() >= next) return Response.json({ status: 'refresh' }, { status: 503, headers });
    const ttl = Math.max(0, Math.floor((expires - Date.now()) / 1000));
    return Response.json(result, {
      headers: { ...headers, 'cache-control': 'public, max-age=' + ttl + ', must-revalidate' },
    });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers });
  }
}
