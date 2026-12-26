export interface StreamCounter {
  // the web client's address through this server
  readonly url: string;

  // the live streams open now
  readonly countOpen: () => number;
  readonly stop: () => Promise<void>;
}

// Stands between a browser and nixie, passes every request on, and counts the live streams that the
// browser holds open. It speaks HTTP/1.1, so a browser keeps to its six connections.
export function startStreamCounter(target: string): StreamCounter {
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
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    fetch: answerRequest,
  });

  return {
    url: `http://localhost:${String(server.port)}`,
    countOpen: () => open.size,
    stop: () => server.stop(true),
  };
}
