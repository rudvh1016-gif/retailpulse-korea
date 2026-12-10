// The public HTML is also bundled in the iPhone app for offline access.
export function GET(request: Request) {
  return Response.redirect(new URL("/worker-iphone/privacy.html", request.url), 307);
}
