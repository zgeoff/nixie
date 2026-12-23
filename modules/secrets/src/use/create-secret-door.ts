import type { Clock } from '@heynixie/kernel';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import type { HttpSend, SecretScrub, SecretSource } from '../types.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals, sendGrant } from './create-token-renewals.ts';
import { createTypedValues } from './create-typed-values.ts';
import { endWithBody } from './end-with-body.ts';
import { openSecretSocket } from './open-secret-socket.ts';
import { runPageFill } from './run-page-fill.ts';
import type {
  Browser,
  LastSource,
  Network,
  PageChecks,
  PageFill,
  SecretSocket,
  SecretUse,
  SignInTrouble,
  SocketRequest,
} from './types.ts';

export interface SecretDoorPlan {
  // what a renewal and the last word to a provider leave through
  readonly network: Pick<Network, 'fetch'>;
  readonly clock: Clock;
  readonly scrub: SecretScrub;
}

export interface SecretDoor {
  readonly fetch: (
    use: SecretUse,
    url: string,
    init: RequestInit,
    send: HttpSend,
  ) => Promise<Response>;
  readonly connect: (
    use: SecretUse,
    url: string,
    request: SocketRequest,
    connect: Network['connect'],
  ) => Promise<SecretSocket>;
  readonly fillPage: (fill: PageFill, browser: Browser) => Promise<string>;
  readonly pageChecks: PageChecks;

  // Ends every use of a secret that was removed or given a new value.
  readonly cut: (ref: string) => void;

  // Why a sign-in's renewals fail, or null.
  readonly getTrouble: (ref: string) => SignInTrouble | null;

  // Renews a sign-in now, though nobody uses it. Throws what the renewal met.
  readonly renew: (use: SecretUse) => Promise<void>;

  // Tells the provider to end a removed grant. It never throws, because nothing waits on it.
  readonly revoke: (
    use: SecretUse,
    last: LastSource,
    signal: AbortSignal,
  ) => Promise<'ended' | 'refused' | 'unknown'>;
}

// The one place a secret leaves nixie: in a request, on a socket, or typed into a page. Every check
// is here. A transport is handed what it may send and gives back the reply, so it can't skip one.
export function createSecretDoor(plan: SecretDoorPlan): SecretDoor {
  const requests = createRequestsInFlight();
  const renewals = createTokenRenewals({ ...plan, requests });
  const typed = createTypedValues(plan.scrub);

  const toSource = (use: SecretUse): SecretSource => {
    const grant = use.grant;

    return grant === undefined
      ? use.source
      : {
          read: (signal) => waitOrStop(renewals.read(use.ref, grant), signal),
          readAfterRefusal: (refused, signal) =>
            waitOrStop(renewals.readAfterRefusal(use.ref, grant, refused), signal),
        };
  };

  return {
    pageChecks: typed.checks,
    fetch: async (use, url, init, send) => {
      const request = requests.start(use.ref, init.signal);

      const boundFetch = makeBoundFetch({
        binding: use.binding,
        source: toSource(use),
        send,
        scrub: plan.scrub,
      });

      let reply: Response;

      try {
        reply = await boundFetch(url, { ...init, signal: request.signal });
      } catch (error) {
        request.end();
        throw error;
      }

      return endWithBody(reply, request);
    },

    connect: (use, url, request, connect) =>
      openSecretSocket(
        {
          network: { connect },
          scrub: plan.scrub,
          binding: use.binding,
          source: toSource(use),
          headers: request.headers,
          request: requests.start(use.ref, request.signal),
        },
        url,
      ),

    fillPage: async (fill, browser) => {
      const started = fill.fields.map((field) => requests.start(field.use.ref, fill.signal));
      const signal = AbortSignal.any(started.map((request) => request.signal));

      try {
        return await runPageFill({ browser, typed, scrub: plan.scrub }, fill, signal);
      } finally {
        for (const request of started) {
          request.end();
        }
      }
    },

    cut: (ref) => {
      requests.cut(ref);
      renewals.drop(ref);
    },

    getTrouble: renewals.getTrouble,

    renew: async (use) => {
      if (use.grant !== undefined) {
        await renewals.renew(use.ref, use.grant);
      }
    },

    revoke: async (use, last, signal) => {
      const grant = use.grant;
      const revokeURL = grant?.revokeURL;

      // A value nixie can't open can't be sent, so the provider may still hold it.
      const read = await last.read(signal).catch(() => null);

      if (read === null) {
        return 'unknown';
      }

      if (grant === undefined || revokeURL === undefined || read.kind === 'missing') {
        return 'refused';
      }

      plan.scrub.add(read.value);

      const reply = await sendGrant(plan, grant, {
        url: revokeURL,
        token: { token: read.value },
        signal,
      }).catch(() => null);

      // A provider says yes to ending a token it has already replaced, so that yes proves nothing.
      if (reply === null || (reply.isOK && read.isUnsure)) {
        return 'unknown';
      }

      return reply.isOK ? 'ended' : 'refused';
    },
  };
}

// Gives up the wait when the caller stops. The renewal goes on for whoever else waits for it.
async function waitOrStop<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const stopped = Promise.withResolvers<never>();

  const stop = (): void => {
    stopped.reject(signal.reason);
  };

  signal.throwIfAborted();
  signal.addEventListener('abort', stop, { once: true });

  try {
    return await Promise.race([work, stopped.promise]);
  } finally {
    signal.removeEventListener('abort', stop);
  }
}
