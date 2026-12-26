// A fetch that sends a request to a loopback host or a unix socket, and rejects every other one
// after it reports the request. The caller may catch the rejection, so the report is what fails
// the test.
export function makeGuardedFetch(
  send: typeof fetch,
  onRefused: (request: string) => void,
): typeof fetch {
  const guarded = (input: string | URL | Request, init?: BunFetchRequestInit) => {
    const url = input instanceof Request ? input.url : input.toString();

    if (typeof init?.unix === 'string' || isLoopbackURL(url)) {
      return send(input, init);
    }

    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');

    onRefused(`${method} ${url}`);

    return Promise.reject(new Error(`a test never sends a request to an outside host: ${url}`));
  };

  return Object.assign(guarded, { preconnect: send.preconnect });
}

// The names that a server on this host answers to, as a URL's hostname gives them.
const loopbackHosts = new Set(['127.0.0.1', '[::1]', 'localhost']);

function isLoopbackURL(url: string): boolean {
  return loopbackHosts.has(URL.parse(url)?.hostname ?? '');
}
