import type { AgentOptions } from '@heynixie/agent';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { ModelReaderNeeds } from './make-model-reader.ts';

// Every feature's question runs on the model the user picked for small requests, and never waits for
// one.
export function buildNixieAsks(
  needs: Pick<ModelReaderNeeds, 'readModel' | 'readSandboxHost'>,
): NonNullable<AgentOptions<ProviderProfile>['asks']> {
  return {
    readModel: async (wired) => {
      if (!needs.readSandboxHost().isReady) {
        return null;
      }

      const read = await needs.readModel(wired, { role: 'small' });

      return read?.kind === 'ready' ? read : null;
    },
  };
}
