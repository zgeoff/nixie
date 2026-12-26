import type { Harness, SendOut } from '@heynixie/agent';
import type { PersistentKind } from '@heynixie/sandboxes';
import type { Clock } from '@zgeoff/std';
import { MODEL_GUEST_LIMITS } from '../constants.ts';
import { HOST_FRAME_LIMIT_BYTES, REQUEST_LIMIT_BYTES } from '../protocol/constants.ts';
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
    harness: (profile, send, openGuest) => ({
      maxRequestBytes: pickRequestLimit(profile),
      stream: (request, signal) =>
        streamListed(requests, { key: request.cacheKey, profile, send }, (requestID) =>
          sandboxModelProvider({
            profile: toGuestProfile(profile, requestID),
            clock: plan.clock,
            startGuest: async () => {
              const guest = await openGuest(request.cacheKey, signal);

              return startModelGuest(guest, {
                clock: plan.clock,
                writeScript: () => writeScript(guest),
              });
            },
          }).stream(request, signal),
        ),
    }),
  };
}

// As long as the ID that each request gets.
const REQUEST_ID_SAMPLE = '0'.repeat(36);

// The frame carries the profile beside the request, so a long profile leaves the request less room.
function pickRequestLimit(profile: ProviderProfile): number {
  const besideRequest = {
    type: 'request',
    request: 0,
    profile: toGuestProfile(profile, REQUEST_ID_SAMPLE),
    body: null,
  };

  const besideBytes = Buffer.byteLength(JSON.stringify(besideRequest));

  return Math.min(REQUEST_LIMIT_BYTES, HOST_FRAME_LIMIT_BYTES - besideBytes);
}

interface RequestRoute {
  readonly key: string;
  readonly profile: ProviderProfile;
  readonly send: SendOut;
}

// Lists the request while it streams. Its end, however it comes, also ends what it still has out to
// the provider. A failure ends that first, so a request it calls free can't go out late.
async function* streamListed(
  requests: Map<string, OpenRequest>,
  route: RequestRoute,
  stream: (requestID: string) => AsyncIterable<ModelEvent>,
): AsyncGenerator<ModelEvent> {
  const requestID = crypto.randomUUID();

  const over = new AbortController();

  const open: OpenRequest = { ...route, over: over.signal, isSent: false, mayCost: false };

  requests.set(requestID, open);

  const end = () => {
    requests.delete(requestID);
    over.abort();
  };

  try {
    for await (const event of stream(requestID)) {
      if (event.kind === 'failed') {
        end();
      }

      yield event.kind === 'failed' && !open.mayCost ? toFree(event) : event;
    }
  } finally {
    end();
  }
}

// The provider never got the request, or refused it with its status, so any usage that the guest
// reports is none of its own.
function toFree(event: Extract<ModelEvent, { kind: 'failed' }>): ModelEvent {
  const { usage: _usage, ...rest } = event;

  return { ...rest, isFree: true };
}
