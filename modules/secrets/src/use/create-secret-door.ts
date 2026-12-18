import type { Clock } from '@heynixie/kernel';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import type { SecretRef, SecretReplace } from '../stored/types.ts';
import type { SecretScrub, SecretSource } from '../types.ts';
import { createHeldKeys } from './create-held-keys.ts';
import type { Tap } from './create-held-keys.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals, sendGrant } from './create-token-renewals.ts';
import { createTypedValues } from './create-typed-values.ts';
import { endWithBody } from './end-with-body.ts';
import { openSecretSocket } from './open-secret-socket.ts';
import { runPageFill } from './run-page-fill.ts';
import { toSecretKey } from './to-secret-key.ts';
import type {
  FillRequest,
  LastSource,
  Network,
  OpenBrowser,
  SecretOwner,
  SecretSocket,
  SecretUse,
} from './types.ts';

export interface SecretDoorPlan {
  readonly network: Network;
  readonly openBrowser: OpenBrowser;
  readonly clock: Clock;
  readonly scrub: SecretScrub;
}

interface CommitHooks {
  readonly afterCommit: (hook: () => void) => void;
}

// What one feature gets for one kind of its own secrets. No method takes the feature's name.
export interface SecretUses {
  readonly fetch: (use: SecretUse, url: string, init?: RequestInit) => Promise<Response>;
  readonly connect: (use: SecretUse, url: string, signal: AbortSignal) => Promise<SecretSocket>;
  readonly fillPage: (request: FillRequest) => Promise<string>;

  // Withdraws the secret in the feature's store. Once that commits, it cuts every use in flight and
  // refuses each later one. A store that holds no such secret changes nothing here either.
  readonly withdraw: <Tx extends CommitHooks>(
    tx: Tx,
    ref: SecretRef,
    writeWithdrawal: (tx: Tx, ref: SecretRef) => Promise<SecretReplace>,
  ) => Promise<SecretReplace>;

  // Ends the uses that run now, once the change that calls for it commits. Later ones are fine.
  readonly interrupt: (tx: CommitHooks, ref: SecretRef) => void;

  // Tells the provider to end a withdrawn grant. It never throws, because nothing waits on it.
  readonly revoke: (
    use: SecretUse,
    last: LastSource,
    signal: AbortSignal,
  ) => Promise<'ended' | 'refused' | 'unknown'>;
}

export interface SecretDoor {
  // The service calls it for each feature that uses secrets. A feature never holds the door.
  readonly forFeature: (owner: SecretOwner) => SecretUses;

  // The transport answers a question through this when a passkey tap came with it. The answer says
  // whether it approved the action, and the key is good for nothing when it didn't.
  readonly answerWithTap: (tap: Tap, answer: () => Promise<boolean>) => Promise<boolean>;
}

// The one place a secret leaves nixie: in a request, on a socket, or typed into a page. A feature
// asks for the use and gets the answer, never the value.
export function createSecretDoor(plan: SecretDoorPlan): SecretDoor {
  const requests = createRequestsInFlight();
  const keys = createHeldKeys(plan.clock);

  const renewals = createTokenRenewals({
    ...plan,
    requests: { ...requests, start: (key, signal) => requests.start(key, signal, 'renewal') },
  });

  const typed = createTypedValues(plan.scrub);
  const browser = plan.openBrowser(typed.checks);

  const toSource = (key: string, use: SecretUse): SecretSource => {
    const grant = use.grant;

    return grant === undefined
      ? use.source
      : { read: (signal) => waitOrStop(renewals.read(key, grant), signal) };
  };

  return {
    forFeature: (owner) => ({
      fetch: async (use, url, init = {}) => {
        const key = toSecretKey(owner, use.ref);
        const request = requests.start(key, init.signal);

        const boundFetch = makeBoundFetch({
          binding: use.binding,
          source: toSource(key, use),
          send: plan.network.fetch,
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

      connect: (use, url, signal) => {
        const key = toSecretKey(owner, use.ref);

        return openSecretSocket(
          {
            network: plan.network,
            scrub: plan.scrub,
            binding: use.binding,
            source: toSource(key, use),
            request: requests.start(key, signal),
          },
          url,
        );
      },

      fillPage: async (fill) => {
        const started = fill.fields.map((field) =>
          requests.start(toSecretKey(owner, field.use.ref), fill.signal),
        );

        const signal = AbortSignal.any(started.map((request) => request.signal));

        try {
          return await runPageFill(
            { browser, typed, keys, scrub: plan.scrub, owner },
            fill,
            signal,
          );
        } finally {
          for (const request of started) {
            request.end();
          }
        }
      },

      withdraw: async (tx, ref, writeWithdrawal) => {
        const written = await writeWithdrawal(tx, ref);

        if (written.kind === 'applied') {
          const key = toSecretKey(owner, ref);

          tx.afterCommit(() => {
            requests.cut(key);
            renewals.drop(key);
          });
        }

        return written;
      },

      interrupt: (tx, ref) => {
        tx.afterCommit(() => {
          requests.interrupt(toSecretKey(owner, ref));
        });
      },

      revoke: async (use, last, signal) => {
        const grant = use.grant;

        const read = await last.read(signal);

        if (grant === undefined || read.kind === 'missing') {
          return 'refused';
        }

        plan.scrub.add(read.value);

        const reply = await sendGrant(plan, grant, {
          url: grant.revokeURL,
          token: { token: read.value },
          signal,
        }).catch(() => null);

        // A provider says yes to ending a token it has already replaced, so that yes proves nothing.
        if (reply === null || (reply.ok && read.isUnsure)) {
          return 'unknown';
        }

        return reply.ok ? 'ended' : 'refused';
      },
    }),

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
