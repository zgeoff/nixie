import type { Clock } from '@heynixie/kernel';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import type { HttpSend, SecretScrub, SecretSource } from '../types.ts';
import { createHeldKeys } from './create-held-keys.ts';
import type { Tap } from './create-held-keys.ts';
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

  // Ends every use of a secret that was removed.
  readonly cut: (ref: string) => void;

  // Tells the provider to end a removed grant. It never throws, because nothing waits on it.
  readonly revoke: (
    use: SecretUse,
    last: LastSource,
    signal: AbortSignal,
  ) => Promise<'ended' | 'refused' | 'unknown'>;

  // The answer says whether it approved the action, and the key is good for nothing when it didn't.
  readonly answerWithTap: (tap: Tap, answer: () => Promise<boolean>) => Promise<boolean>;
}

// The one place a secret leaves nixie: in a request, on a socket, or typed into a page. Every check is
// here. A transport is handed what it may send and gives back the reply, so it can't skip one.
export function createSecretDoor(plan: SecretDoorPlan): SecretDoor {
  const requests = createRequestsInFlight();
  const keys = createHeldKeys(plan.clock);
  const renewals = createTokenRenewals({ ...plan, requests });
  const typed = createTypedValues(plan.scrub);

  const toSource = (use: SecretUse): SecretSource => {
    const grant = use.grant;

    return grant === undefined
      ? use.source
      : { read: (signal) => waitOrStop(renewals.read(use.ref, grant), signal) };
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

      if (reply.status === 401) {
        renewals.dropRefused(use.ref);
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
        return await runPageFill({ browser, typed, keys, scrub: plan.scrub }, fill, signal);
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

    revoke: async (use, last, signal) => {
      const grant = use.grant;
      const revokeURL = grant?.revokeURL;

      const read = await last.read(signal);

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
      if (reply === null || (reply.ok && read.isUnsure)) {
        return 'unknown';
      }

      return reply.ok ? 'ended' : 'refused';
    },

    answerWithTap: (tap, answer) => {
      const decided = Promise.withResolvers<boolean>();

      keys.hold(tap, decided.promise);

      return runAnswer(answer, decided.resolve);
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

// An answer that fails decides that its key is good for nothing, before the failure goes on.
async function runAnswer(
  answer: () => Promise<boolean>,
  decide: (isApproved: boolean) => void,
): Promise<boolean> {
  try {
    const isApproved = await answer();

    decide(isApproved);

    return isApproved;
  } catch (error) {
    decide(false);
    throw error;
  }
}
