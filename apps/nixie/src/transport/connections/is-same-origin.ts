// Whether a page of this server sent the request. A proxy that ends TLS passes the host on, and the
// browser always names the page's own origin when it opens a WebSocket.
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');

  return origin !== null && URL.canParse(origin) && new URL(origin).host === host;
}
