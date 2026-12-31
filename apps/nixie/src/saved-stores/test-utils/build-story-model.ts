import type { ModelProvider, OpenGuest } from '@heynixie/agent';
import { createSandboxHarness } from '@heynixie/model-provider';
import { systemClock } from '@zgeoff/std';
import type { NixieModelDeps } from '../../start/types.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import type { NixieRuntime } from '../../types.ts';

// The deployment's model binding for the story, whose every profile asks the provider given. It starts
// on the model that finds its tools by search, because the list of every tool would take most of the
// room of a saved store. Each request opens its transcript's sandbox first, as the real harness does, and sends nothing from it.
export function buildStoryModel(provider: ModelProvider, runtime: NixieRuntime): NixieModelDeps {
  const sending = createSandboxHarness({
    image: 'orchard-guest',
    guestScript: new Uint8Array(0),
    clock: systemClock,
  });

  return {
    ...buildScriptedModels(),
    first: { choice: { provider: 'shed', model: 'orchard-small', effort: 'low' } },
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
