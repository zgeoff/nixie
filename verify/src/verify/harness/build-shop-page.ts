export function buildShopPage(body: string): Response {
  return new Response(`<!doctype html><html lang="en"><body>${body}</body></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
