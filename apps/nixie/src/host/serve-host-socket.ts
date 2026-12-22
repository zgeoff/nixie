import { rmSync } from 'node:fs';
import { implement } from '@orpc/server';
import { RPCHandler } from '@orpc/server/fetch';
import type { NixieHost } from '../start/open-nixie-host.ts';
import { hostContract } from './host-contract.ts';
import type { BackupAnswer } from './host-contract.ts';
import { runLogExport } from './run-log-export.ts';

export interface HostSocket {
  readonly stop: () => Promise<void>;
}

// Only the user running nixie may open the socket, from the moment it exists.
const OWNER_ONLY_UMASK = 0o177;

// Serves the operator's host calls on a Unix socket that only the user running nixie may open, as
// v1's host socket did. Call it only on a started host, which holds the store, so a socket file
// left at the path belongs to a host that is gone. Throws when the socket can't open.
export function serveHostSocket(
  hostCommands: NixieHost['hostCommands'],
  backup: (folder: string) => Promise<BackupAnswer>,
  socketPath: string,
): HostSocket {
  const implementer = implement(hostContract);

  const router = implementer.router({
    issueCode: implementer.issueCode.handler(async () => {
      const issued = await hostCommands.act('devices.issue-operator-code', {});

      if (issued.kind !== 'done') {
        throw new Error(`devices.issue-operator-code answered ${issued.kind}`);
      }

      return { code: issued.value.code, expiresAtMs: issued.value.expiresAtMs };
    }),
    ping: implementer.ping.handler(() => ({})),
    backup: implementer.backup.handler((call) => backup(call.input.folder)),
    exportLog: implementer.exportLog.handler((call) => runLogExport(hostCommands, call.input.path)),
  });

  const handler = new RPCHandler(router);

  rmSync(socketPath, { force: true });

  // Bun creates the socket file with the process umask, so a chmod after it would leave a moment
  // at a wider mode. Bun.serve binds synchronously, so the umask is back before anything else runs.
  const previousUmask = process.umask(OWNER_ONLY_UMASK);

  try {
    const server = Bun.serve({
      unix: socketPath,

      // The copy of a large store runs past Bun's default idle limit, which would cut its answer.
      idleTimeout: 0,
      fetch: async (request) => {
        const result = await handler.handle(request, { prefix: '/rpc' });

        return result.matched ? result.response : new Response('not found', { status: 404 });
      },
    });

    return {
      stop: async () => {
        await server.stop(true);

        rmSync(socketPath, { force: true });
      },
    };
  } finally {
    process.umask(previousUmask);
  }
}
