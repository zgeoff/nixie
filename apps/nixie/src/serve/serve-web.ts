import { createHTTPTransport } from '@heynixie/http-surface';
import type { HTTPTransport, LiveFeeds } from '@heynixie/http-surface';
import type { Clock } from '@heynixie/kernel';
import type { NixieHost } from '../start/open-nixie-host.ts';

// How often an open live stream checks its session again, so a revoke reaches it.
const SESSION_RECHECK_MS = 30_000;

export interface WebIO {
  readonly clock: Clock;
  readonly print: (line: string) => void;

  // The feeds that the pages open, which the features were made with.
  readonly live: LiveFeeds;
}

// The web server over the host's own parts.
export function serveWeb(nixie: NixieHost, io: WebIO): HTTPTransport {
  return createHTTPTransport({
    openCapability: (caller) => nixie.youOn(caller.sessionID),
    live: io.live,
    actor: nixie.actors.owner,
    signedIn: nixie.sessions,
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
}
