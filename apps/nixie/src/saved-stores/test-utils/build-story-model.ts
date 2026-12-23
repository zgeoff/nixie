import type { ModelProvider, OpenGuest } from '@heynixie/agent';
import { createSandboxHarness } from '@heynixie/model-provider';
import { systemClock } from '@zgeoff/std';
import type { NixieModelDeps } from '../../start/build-nixie-features.ts';
import type { NixieRuntime } from '../../types.ts';

// The deployment's model binding for the story, whose every profile asks the provider given. Each
// request opens its transcript's sandbox first, as the real harness does, and sends nothing from it.
export function buildStoryModel(provider: ModelProvider, runtime: NixieRuntime): NixieModelDeps {
  const sending = createSandboxHarness({
    image: 'orchard-guest',
    guestScript: new Uint8Array(0),
    clock: systemClock,
  });

  return {
    bootstrap: {
      profile: {
        api: 'anthropic-messages',
        model: 'orchard-large',
        baseURL: 'https://models.orchard.test/v1',
        credential: { kind: 'api_key' },
        effort: 'medium',
        cacheLifetime: 'short',
      },
      contextWindow: 200_000,
    },
    send: () => Promise.reject(new Error('the story sends no model request')),
    harness: (_profile, _send, openGuest) => openGuestFirst(provider, openGuest),
    sandboxes: { kind: sending.kind, runtime },
  };
}

function openGuestFirst(provider: ModelProvider, openGuest: OpenGuest): ModelProvider {
  return {
    stream: async function* stream(request, signal) {
      await openGuest(request.cacheKey, signal);

      yield* provider.stream(request, signal);
    },
  };
}
