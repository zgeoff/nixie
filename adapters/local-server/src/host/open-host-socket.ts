import { rmSync } from 'node:fs';
import { withFileLock } from '@zgeoff/std/with-file-lock';
import type { ServeRefusal } from '../types.ts';
import { readSocketUse } from './read-socket-use.ts';

export type OpenedSocket =
  | { readonly kind: 'open'; readonly close: () => Promise<void> }
  | ServeRefusal;

// Another nixie holds the lock only while it opens or closes its own socket.
const LOCK_WAIT_MS = 1000;

// Opens the socket, and replaces one that a killed nixie left. A socket that takes a connection
// belongs to a nixie that runs, even one too busy or frozen to answer, so it stays.
export async function openHostSocket(
  socketPath: string,
  answerRequest: (request: Request) => Promise<Response>,
  onFault: (error: unknown) => void,
): Promise<OpenedSocket> {
  const lockPath = `${socketPath}.lock`;

  try {
    const opened = await withFileLock(
      lockPath,
      async (): Promise<OpenedSocket> => {
        const use = await readSocketUse(socketPath);

        if (use.kind === 'taken') {
          return {
            kind: 'refused',
            reason: 'already-running',
            detail: `a nixie runs on this data, and listens at ${socketPath}; stop it first`,
          };
        }

        if (use.kind === 'unknown') {
          return toRefusal(socketPath, use.error);
        }

        rmSync(socketPath, { force: true });

        const server = serveOwnerOnly(socketPath, answerRequest, onFault);

        return {
          kind: 'open',

          // Under the lock, so the removal never takes the socket of a nixie that starts meanwhile.
          close: async () => {
            const closed = await withFileLock(
              lockPath,
              async () => {
                await server.stop(true);

                rmSync(socketPath, { force: true });
              },
              { waitMs: LOCK_WAIT_MS },
            );

            // A start that hangs with the lock can't keep this one listening. The next start replaces
            // the file, because nothing listens on it.
            if (closed.kind === 'busy') {
              await server.stop(true);
            }
          },
        };
      },
      { waitMs: LOCK_WAIT_MS },
    );

    return opened.kind === 'ran'
      ? opened.value
      : {
          kind: 'refused',
          reason: 'already-running',
          detail: `another nixie on this data is opening or closing ${socketPath}; try again once it has ended`,
        };
  } catch (error) {
    return toRefusal(socketPath, error);
  }
}

function toRefusal(socketPath: string, error: unknown): ServeRefusal {
  return { kind: 'refused', reason: 'host-socket', detail: `${socketPath}: ${String(error)}` };
}

// Only the user running nixie may open the socket, from the moment it exists.
const OWNER_ONLY_UMASK = 0o177;

// Bun creates the socket file with the process umask, so a chmod after it would leave a moment at a
// wider mode. Bun.serve binds synchronously, so the umask is back before anything else runs.
function serveOwnerOnly(
  socketPath: string,
  answerRequest: (request: Request) => Promise<Response>,
  onFault: (error: unknown) => void,
): Bun.Server<undefined> {
  const previousUmask = process.umask(OWNER_ONLY_UMASK);

  try {
    return Bun.serve({
      unix: socketPath,

      // The copy of a large store runs past Bun's default idle limit, which would cut its answer.
      idleTimeout: 0,
      fetch: answerRequest,
      development: false,
      error: (error) => {
        onFault(error);

        return new Response(null, { status: 500 });
      },
    });
  } finally {
    process.umask(previousUmask);
  }
}
