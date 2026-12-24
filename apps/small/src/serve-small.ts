import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { createHTTPTransport, createLiveFeeds } from '@heynixie/http-surface';
import type { Caller, HTTPTransport, OpenCapability } from '@heynixie/http-surface';
import type { Clock, IDSource, UntypedCapability } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { SESSION_RECHECK_MS, WEB_TRANSPORT } from './constants.ts';
import type { StartedSmall } from './types.ts';

export interface ServeIO {
  readonly clock: Clock;
  readonly ids: IDSource;
}

type CallerCapability = ReturnType<OpenCapability> & Pick<UntypedCapability, 'listOffered'>;

// The web server over a small distribution that runs.
export function serveSmall(small: StartedSmall, io: ServeIO): HTTPTransport {
  const host = small.host;

  const signIn = host.capability(small.actors['sign-in'], small.capabilities.for('sign-in'), {
    transport: WEB_TRANSPORT,
  });

  const pickCapability = (caller: Caller) =>
    match(caller)
      .returnType<CallerCapability>()
      .with({ kind: 'session' }, (session) =>
        host.capability(small.actors.owner, small.capabilities.for('you'), {
          transport: WEB_TRANSPORT,
          inspection: true,
          cause: [{ type: SESSION_SUBJECT_TYPE, id: session.sessionID }],
        }),
      )
      .with({ kind: 'signed-out' }, () => signIn)
      .with({ kind: 'reader' }, () => {
        throw new Error('this distribution gives no reader a token');
      })
      .exhaustive();

  return createHTTPTransport({
    openCapability: pickCapability,
    listOffered: (caller) => host.readPorts((wired) => pickCapability(caller).listOffered(wired)),
    live: createLiveFeeds({ clock: io.clock, ids: io.ids, log: small.log }),
    signedIn: small.signedIn,
    readHeadSeq: () => host.readHeadSeq(),

    // It shows an answer once it is whole.
    readCurrentPreviews: () => Promise.resolve([]),
    clock: io.clock,
    sessionRecheckMs: SESSION_RECHECK_MS,
    files: null,
    locks: null,
    finishSignIn: null,
    connections: [],
    framePages: [],
    origin: null,
    log: small.log,
  });
}
