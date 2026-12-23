import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import type { AddressRule } from '../address/types.ts';
import type { NetworkOptions } from '../types.ts';
import { MAX_HELD_BYTES } from './constants.ts';
import { createByteBudget } from './create-byte-budget.ts';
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

      const budget = createByteBudget(MAX_HELD_BYTES);
      const serving = { count: 0 };

      const serve = async (client: Socket): Promise<void> => {
        const closed = Promise.withResolvers<undefined>();

        serving.count += 1;

        sockets.add(client);

        client.once('close', () => {
          sockets.delete(client);
          closed.resolve(undefined);
        });

        // A lookup can outlast the guest that asked for it, and counts until it ends.
        await Promise.allSettled([
          closed.promise,
          serveGuest(client, { ...asked, rule, resolveHost, budget }),
        ]);

        serving.count -= 1;
      };

      const server = createServer((client) => {
        // A socket that fails closes too, and nobody waits to hear why.
        client.on('error', () => {
          client.destroy();
        });

        if (asked.signal.aborted || serving.count >= MAX_CONNECTIONS) {
          client.destroy();

          return;
        }

        void serve(client);
      });

      asked.signal.addEventListener(
        'abort',
        () => {
          for (const socket of sockets) {
            socket.destroy();
          }
        },
        { once: true },
      );

      const port = await listen(server);

      if (asked.signal.aborted) {
        server.close();
        asked.signal.throwIfAborted();
      }

      return {
        port,
        close: () => {
          server.close();
        },
      };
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
