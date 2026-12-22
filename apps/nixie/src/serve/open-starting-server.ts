import type { Clock } from '@zgeoff/std';
import type { PreviewRelay } from '../loop/make-preview-relay.ts';
import type { NixieHost } from '../start/open-nixie-host.ts';
import type { NixieServeSettings } from '../start/pick-nixie-settings.ts';
import { createHTTPTransport } from '../transport/create-http-transport.ts';
import type { HTTPTransport } from '../transport/types.ts';
import { serveNixie } from './serve-nixie.ts';
import type { NixieServer } from './serve-nixie.ts';

// How often an open live stream checks its session again, so a revoke reaches it.
const SESSION_RECHECK_MS = 30_000;

export interface ServerIO {
  readonly clock: Clock;
  readonly print: (line: string) => void;

  // Where the loop's updates arrive; the served live stream carries the conversation's.
  readonly previews: PreviewRelay;
}

interface StartingServer {
  readonly server: NixieServer;

  // Serves the API of the host once its start resolves.
  readonly attach: (nixie: NixieHost) => void;
}

export type OpenedServer =
  | ({ readonly kind: 'open' } & StartingServer)
  | { readonly kind: 'failed'; readonly error: string };

// Opens the server before the host starts, so a probe reads nixie as unready while a service is not
// ready yet. Until the host joins, readiness and the API answer 503 and liveness answers ready.
export function openStartingServer(serve: NixieServeSettings, io: ServerIO): OpenedServer {
  const held: { nixie: NixieHost | null; api: HTTPTransport | null } = { nixie: null, api: null };

  try {
    const server = serveNixie({
      api: {
        answerRequest: (request) =>
          held.api === null
            ? Promise.resolve(Response.json({ status: 'unready' }, { status: 503 }))
            : held.api.answerRequest(request),
      },
      readHeadSeq: () =>
        held.nixie === null
          ? Promise.reject(new Error('nixie is still starting'))
          : held.nixie.host.readHeadSeq(),
      clock: io.clock,
      ...serve,
    });

    const attach = (nixie: NixieHost) => {
      const api = createHTTPTransport({
        you: nixie.you,
        youOn: nixie.youOn,
        actor: nixie.actors.owner,
        sessions: nixie.sessions,
        readHeadSeq: () => nixie.host.readHeadSeq(),
        readCurrentPreviews: nixie.readCurrentPreviews,
        verifyPresence: null,
        clock: io.clock,
        sessionRecheckMs: SESSION_RECHECK_MS,
        files: nixie.files,
        printFailure: (line) => {
          io.print(`warning: ${line}`);
        },
      });

      io.previews.connect(api.writePreview);

      held.nixie = nixie;
      held.api = api;
    };

    return { kind: 'open', server, attach };
  } catch (error) {
    return { kind: 'failed', error: `port ${String(serve.port)}: ${String(error)}` };
  }
}
