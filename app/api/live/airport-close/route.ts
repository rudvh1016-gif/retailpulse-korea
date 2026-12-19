import { getDb } from '../../../../db';
import { CONTENT_API_ROBOTS_TAG } from '../../../../lib/crawl-policy';
import { closeClock } from '../../../../lib/airport-close';
import { createCloseReader } from '../../../../lib/airport-close-read';

export const dynamic = 'force-dynamic';

const read = createCloseReader();

export async function GET(request: Request) {
  const now = new Date();
  const { day, waiting, keys, next } = closeClock(now.toISOString());
  const headers = { 'x-robots-tag': CONTENT_API_ROBOTS_TAG, 'cache-control': 'no-store' };
  try {
    const forecast = new URL(request.url).searchParams.get('view') === 'hours';
    if (waiting) return Response.json({ day, waiting: true, days: [] }, { headers });
    const { result, expires } = await read(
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
