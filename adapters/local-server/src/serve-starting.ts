import type { AcceptSocket, SocketEvents } from '@heynixie/http-surface';
import type { Clock } from '@heynixie/kernel';
import { PAGE_HEADERS } from './constants.ts';
import { makeHostAnswer } from './host/make-host-answer.ts';
import { openHostSocket } from './host/open-host-socket.ts';
import { makeFaultLog } from './make-fault-log.ts';
import type {
  AttachedParts,
  ListenAddress,
  ServeRefusal,
  ServeStartingOptions,
  ServedStart,
} from './types.ts';
import { answerWebRequest } from './web/answer-web-request.ts';
import { buildSocketHandler } from './web/build-socket-handler.ts';

// Opens the host socket, then the port, before anything else of nixie. So health answers through a
// long start, and a second nixie on the same data refuses here and leaves the first one alone.
export async function serveStarting(options: ServeStartingOptions): Promise<ServedStart> {
  const held: { parts: AttachedParts | null; isEnding: boolean } = { parts: null, isEnding: false };

  // Null before the host runs, and again once it begins to stop.
  const readParts = () => (held.isEnding ? null : held.parts);
  const onHostFault = makeFaultLog(options.log, 'host.request_failed');

  const socket = await openHostSocket(
    options.socketPath,
    makeHostAnswer(readParts, onHostFault),
    onHostFault,
  );

  if (socket.kind === 'refused') {
    return socket;
  }

  const onFault = makeFaultLog(options.log, 'web.request_failed');

  const answerRequest = (request: Request, accept: AcceptSocket) =>
    answerWebRequest({ parts: readParts(), webDir: options.webDir, onFault }, request, accept);

  const opened = openPort(options.listen, answerRequest, onFault);

  if (opened.kind === 'refused') {
    await socket.close();

    return opened;
  }

  const server = opened.server;

  return {
    kind: 'serving',
    listening: {
      port: server?.port ?? null,
      attach: (parts) => {
        held.parts = parts;
      },
      endRequests: () => {
        held.isEnding = true;
        held.parts?.web?.stop();
      },
      stop: async () => {
        if (server !== null) {
          await closeServer(server, options.clock);
        }

        await socket.close();
      },
    },
  };
}

type Server = Bun.Server<SocketEvents>;

function openPort(
  listen: ListenAddress | null,
  answerRequest: (request: Request, accept: AcceptSocket) => Promise<Response | null>,
  onFault: (error: unknown) => void,
): { readonly kind: 'open'; readonly server: Server | null } | ServeRefusal {
  if (listen === null) {
    return { kind: 'open', server: null };
  }

  // Bun takes undefined for a request that became a socket.
  const answerOrAccept = async (request: Request, server: Server) => {
    const response = await answerRequest(request, (events) =>
      server.upgrade(request, { data: events }),
    );

    return response ?? undefined;
  };

  try {
    const server = Bun.serve<SocketEvents>({
      hostname: listen.hostname,
      port: listen.port,

      // A live stream can sit quiet longer than Bun's 10 s default.
      idleTimeout: 0,
      fetch: answerOrAccept,
      websocket: buildSocketHandler(onFault),

      // Never Bun's own error page, which holds file paths and source.
      development: false,
      error: (error) => {
        onFault(error);

        // One word, because the failed address may be a health address, which anybody can read.
        return Response.json({ status: 'unready' }, { status: 500, headers: PAGE_HEADERS });
      },
    });

    return { kind: 'open', server };
  } catch (error) {
    return {
      kind: 'refused',
      reason: 'port',
      detail: `port ${String(listen.port)}: ${String(error)}`,
    };
  }
}

// A client that reads its last answer slowly holds a stop this long at most.
const LAST_ANSWERS_MS = 1000;

async function closeServer(server: Server, clock: Clock): Promise<void> {
  const waiting = new AbortController();

  await Promise.race([server.stop(), clock.sleep(LAST_ANSWERS_MS, waiting.signal)]);

  waiting.abort();

  await server.stop(true);
}
