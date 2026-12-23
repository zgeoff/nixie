import type { GuestProxies, GuestProxyRequest } from '../types.ts';

export interface FakeProxies {
  readonly guestProxies: GuestProxies;

  // Each proxy the service started, by its port, until its signal ends it.
  readonly open: Map<number, GuestProxyRequest>;
}

const FIRST_PORT = 9001;

// Proxies in memory, which listen nowhere and give each start a port of its own.
export function createFakeProxies(): FakeProxies {
  const open = new Map<number, GuestProxyRequest>();

  const next = { port: FIRST_PORT };

  return {
    open,
    guestProxies: {
      start: (request) => {
        const port = next.port;

        next.port += 1;

        open.set(port, request);
        request.signal.addEventListener('abort', () => open.delete(port), { once: true });

        return Promise.resolve({ port });
      },
    },
  };
}
