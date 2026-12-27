export interface StreamCounter {
  // the web client's address through this server
  readonly url: string;

  // the live streams open now
  readonly countOpen: () => number;
  readonly stop: () => Promise<void>;
}

interface TestCertificate {
  readonly key: string;
  readonly cert: string;
}

// Stands between a browser and nixie, passes every request on, and counts the live streams that the
// browser holds open. A test certificate lets Chrome negotiate HTTP/2.
export function startStreamCounter(target: string, tls?: TestCertificate): StreamCounter {
  const open = new Set<Request>();

  const answerRequest = (request: Request): Promise<Response> => {
    const url = new URL(request.url);

    if (url.pathname === '/rpc/live/follow') {
      open.add(request);

      request.signal.addEventListener('abort', () => {
        open.delete(request);
      });
    }

    return fetch(new URL(url.pathname + url.search, target), {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: request.signal,
      decompress: false,
    });
  };

  const server = Bun.serve({
    ...(tls === undefined ? {} : { tls, http2: true }),
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answerRequest,
  });

  return {
    url: `${server.url.protocol}//localhost:${String(server.port)}`,
    countOpen: () => open.size,
    stop: () => server.stop(true),
  };
}
