const FINISH_PATH = '/sign-in/finish';
const CARRIED = ['state', 'code', 'error', 'iss'] as const;
const HEADERS = { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } as const;

// Sends the browser on to the page that finishes the sign-in. It changes nothing, so it asks for no
// session. A fragment goes to no server and no log.
export function answerSignInReturn(request: Request): Response {
  if (request.method !== 'GET') {
    return new Response('only GET reads a page', {
      status: 405,
      headers: { ...HEADERS, allow: 'GET' },
    });
  }

  const query = new URL(request.url).searchParams;
  const fragment = new URLSearchParams();

  for (const name of CARRIED) {
    const value = query.get(name);

    if (value !== null) {
      fragment.set(name, value);
    }
  }

  return new Response(null, {
    status: 303,
    headers: { ...HEADERS, location: `${FINISH_PATH}#${fragment.toString()}` },
  });
}
