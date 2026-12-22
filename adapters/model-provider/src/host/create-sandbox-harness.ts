import type { Harness, SendOut } from '@heynixie/agent';
import type { PersistentKind } from '@heynixie/sandboxes';
import type { Clock } from '@zgeoff/std';
import { MODEL_GUEST_LIMITS } from '../constants.ts';
import type { ModelEvent, ProviderProfile } from '../types.ts';
import { answerModelGuest } from './answer-model-guest.ts';
import type { OpenRequest } from './answer-model-guest.ts';
import { makeScriptWriter } from './make-script-writer.ts';
import { sandboxModelProvider } from './sandbox-model-provider.ts';
import { startModelGuest } from './start-model-guest.ts';
import { toGuestProfile } from './to-guest-profile.ts';

export interface SandboxHarnessPlan {
  // The name of a pinned image with Bun on its PATH.
  readonly image: string;

  // The bundled guest entry of this package.
  readonly guestScript: Uint8Array<ArrayBuffer>;
  readonly clock: Clock;
}

export interface SandboxHarness {
  // The kind of the sandboxes that the harness opens, for the service that runs them.
  readonly kind: PersistentKind;
  readonly harness: Harness<ProviderProfile>;
}

// The kind and the harness share the requests that are open now. The harness lists each with its own
// way out, under a random ID that its guest asks with, and the kind's answer finds it by the ID.
export function createSandboxHarness(plan: SandboxHarnessPlan): SandboxHarness {
  const requests = new Map<string, OpenRequest>();

  const writeScript = makeScriptWriter(plan.guestScript);

  return {
    kind: {
      name: 'guest',
      image: plan.image,
      limits: MODEL_GUEST_LIMITS,
      answer: (key, request) => answerModelGuest(requests, key, request),
      carryOver: null,
    },
    harness: (profile, send, openGuest) => {
      const origin = new URL(profile.baseURL).origin;

      return {
        stream: (request, signal) =>
          streamListed(requests, { key: request.cacheKey, origin, send }, (requestID) =>
            sandboxModelProvider({
              profile: toGuestProfile(profile, requestID),
              clock: plan.clock,
              startGuest: async () => {
                const guest = await openGuest(request.cacheKey, signal);

                return startModelGuest(guest, {
                  clock: plan.clock,
                  writeScript: () => writeScript(request.cacheKey, guest),
                });
              },
            }).stream(request, signal),
          ),
      };
    },
  };
}

interface RequestRoute {
  readonly key: string;
  readonly origin: string;
  readonly send: SendOut;
}

// Lists the request while it streams. Its end, however it comes, also ends what it still has out to
// the provider.
async function* streamListed(
  requests: Map<string, OpenRequest>,
  route: RequestRoute,
  stream: (requestID: string) => AsyncIterable<ModelEvent>,
): AsyncGenerator<ModelEvent> {
  const requestID = crypto.randomUUID();

  const over = new AbortController();

  requests.set(requestID, { ...route, over: over.signal });

  try {
    yield* stream(requestID);
  } finally {
    requests.delete(requestID);
    over.abort();
  }
}
