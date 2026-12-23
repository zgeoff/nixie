import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import type { AddressRule } from '../address/types.ts';
import type { NetworkOptions } from '../types.ts';
import { serveGuest } from './serve-guest.ts';
import type { GuestProxies } from './types.ts';

// More than a browser opens at once. A guest that opens more than this holds the host's memory.
const MAX_CONNECTIONS = 512;

// The proxies whose every connection goes to an address that the rule allows.
export function openRuledProxies(
  resolveHost: NetworkOptions['resolveHost'],
  rule: AddressRule,
): GuestProxies {
  return {
    start: async (asked) => {
      asked.signal.throwIfAborted();

      const sockets = new Set<Socket>();

      const server = createServer((client) => {
        if (asked.signal.aborted || sockets.size >= MAX_CONNECTIONS) {
          client.destroy();

          return;
        }

        sockets.add(client);

        client.once('close', () => {
          sockets.delete(client);
        });

        // A socket that fails closes too, and nobody waits to hear why.
        client.on('error', () => {
          client.destroy();
        });

        void serveGuest(client, { ...asked, rule, resolveHost });
      });

      asked.signal.addEventListener(
        'abort',
        () => {
          server.close();

          for (const socket of sockets) {
            socket.destroy();
          }
        },
        { once: true },
      );

      const port = await listen(server);

      asked.signal.throwIfAborted();

      return { port };
    },
  };
}

async function listen(server: Server): Promise<number> {
  const listening = Promise.withResolvers<undefined>();

  server.once('error', listening.reject);

  server.listen(0, '127.0.0.1', () => {
    listening.resolve(undefined);
  });

  await listening.promise;

  const address = server.address();

  if (address === null || typeof address === 'string') {
    throw new Error('the proxy listens on no port');
  }

  return address.port;
}
