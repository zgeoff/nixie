import { createHTTPTransport } from '@heynixie/http-surface';
import type { HTTPTransport, LiveFeeds } from '@heynixie/http-surface';
import type { Clock, Log } from '@heynixie/kernel';
import type { NixieHost } from '../start/open-nixie-host.ts';

// How often an open live stream checks its session again, so one unused for too long ends.
const SESSION_RECHECK_MS = 30_000;

export interface WebIO {
  readonly clock: Clock;
  readonly log: Log;

  // The feeds that the pages open, which the features were made with.
  readonly live: LiveFeeds;
}

// The web server over the host's own parts.
export function serveWeb(nixie: NixieHost, io: WebIO): HTTPTransport {
  return createHTTPTransport({
    openCapability: nixie.openCapability,
    listOffered: nixie.listOffered,
    live: io.live,
    signIn: nixie.devices,
    tapKeys: nixie.tapKeys,
    readHeadSeq: () => nixie.host.readHeadSeq(),
    readCurrentPreviews: nixie.readCurrentPreviews,
    clock: io.clock,
    sessionRecheckMs: SESSION_RECHECK_MS,
    files: nixie.files,
    finishSignIn: nixie.finishSignIn,
    connections: [...nixie.connections, nixie.screens.view],
    framePages: [nixie.screens.page],
    origin: nixie.origin,
    downloads: nixie.downloads,
    log: io.log,
  });
}
