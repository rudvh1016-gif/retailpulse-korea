// The app handles a direct tap locally. A browser can read the same instructions.
export function GET() {
  return new Response(null, { status: 302, headers: {
    Location: '/privacy/iphone#connection',
    'Cache-Control': 'no-store',
  } });
}
