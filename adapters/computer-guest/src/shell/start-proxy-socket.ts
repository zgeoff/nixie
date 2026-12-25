import { chmod, chown } from 'node:fs/promises';
import type { Server, Socket } from 'node:net';
import { connect, createServer } from 'node:net';
import { removeStaleFiles } from '../desktop/remove-stale-files.ts';

export interface ProxySocketOptions {
  readonly path: string;

  // the port of the proxy that every connection goes on to
  readonly port: number;

  // the group that may open the socket, or null for a test, which has only its own user
  readonly gid: number | null;
}

// A unix socket that leads to the proxy, for commands whose network namespace holds no other way
// out. A socket file crosses that border, and a port doesn't.
export async function startProxySocket(options: ProxySocketOptions): Promise<Server> {
  await removeStaleFiles([options.path]);

  const server = createServer((client) => {
    const proxy = connect({ host: '127.0.0.1', port: options.port });

    client.pipe(proxy);
    proxy.pipe(client);

    joinEnds(client, proxy);
    joinEnds(proxy, client);
  });

  const listening = Promise.withResolvers<void>();

  server.once('error', listening.reject);
  server.listen(options.path, listening.resolve);

  await listening.promise;

  if (options.gid !== null) {
    await chown(options.path, 0, options.gid);
    await chmod(options.path, 0o660);
  }

  return server;
}

function joinEnds(one: Socket, other: Socket): void {
  const stopOther = () => {
    other.destroy();
  };

  one.on('error', stopOther);
  one.on('close', stopOther);
}
