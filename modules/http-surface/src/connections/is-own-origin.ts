// Whether a page of nixie sent the request. A browser puts the page's origin on each WebSocket it
// opens, and a script can't change it.
export function isOwnOrigin(request: Request, origin: string | null): boolean {
  const sent = request.headers.get('origin');

  if (sent === null || !URL.canParse(sent)) {
    return false;
  }

  // The scheme is left out, because a proxy that ends https hands the request on as http.
  return origin === null
    ? new URL(sent).host === new URL(request.url).host
    : new URL(sent).origin === new URL(origin).origin;
}
