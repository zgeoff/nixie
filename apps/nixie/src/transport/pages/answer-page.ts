import type { FramePage } from '../types.ts';

export const PAGES_PATH = '/rpc/pages/';

// Answers a page that a feature serves. Its origin is always a sandbox, so a page someone opens by
// its address can't act as the signed-in user.
export async function answerPage(pages: readonly FramePage[], request: Request): Promise<Response> {
  const [name = '', ...rest] = new URL(request.url).pathname.slice(PAGES_PATH.length).split('/');

  const page = pages.find((item) => item.name === name);

  if (page === undefined || request.method !== 'GET') {
    return new Response('not found', { status: 404 });
  }

  const answered = await page.answer(rest.join('/'), request);

  const headers = new Headers(answered.headers);

  headers.append('content-security-policy', 'sandbox allow-scripts');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');

  if (!headers.has('cache-control')) {
    headers.set('cache-control', 'private, no-store');
  }

  return new Response(answered.body, { status: answered.status, headers });
}
