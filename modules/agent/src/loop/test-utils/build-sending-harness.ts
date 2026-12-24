import type { Harness, ModelProvider } from '../../types.ts';

// The harness of a provider that a request's bytes really go to, before the script answers it.
export function buildSendingHarness(provider: ModelProvider): Harness<unknown> {
  return (_profile, send) => ({
    stream: async function* stream(request, signal) {
      await send('https://models.garden.test/v1', {
        method: 'POST',
        body: JSON.stringify({ system: request.system, messages: request.messages }),
      });

      yield* provider.stream(request, signal);
    },
  });
}
