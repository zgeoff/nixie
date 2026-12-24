import type { AgentOptions } from '@heynixie/agent';
import type { WiredRead } from '@heynixie/kernel';
import type { ProviderProfile } from '@heynixie/model-provider';
import type { createModels } from '@heynixie/models';
import type { SandboxHost } from '@heynixie/sandboxes';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { TASKS_FEATURE } from '../start/constants.ts';

export interface ModelReaderNeeds extends Pick<
  ReturnType<typeof createModels<ProviderProfile>>,
  'readModel'
> {
  // How the host of the sandbox that sends each request is. While it isn't ready, each turn waits.
  readonly readSandboxHost: () => SandboxHost;

  // Whether a task's thread may run only on a model whose price nixie knows.
  readonly needsPrice: (wired: WiredRead, threadID: string) => Promise<boolean>;
}

const UNPRICED_TEXT =
  "The task has a dollar limit, and nixie doesn't know what its model costs. Choose a model with a known price to let it go on.";

// Reads the model that a thread's next request goes to, or what the thread waits for.
export function makeModelReader(
  needs: ModelReaderNeeds,
): AgentOptions<ProviderProfile>['readModel'] {
  return async (wired, asked) => {
    if (!needs.readSandboxHost().isReady) {
      return { kind: 'sandbox-host' };
    }

    const role = asked.feature === TASKS_FEATURE ? 'task' : 'conversation';

    const read = await needs.readModel(wired, { role, inTurn: asked.inTurn });

    invariant(read !== null, 'only small requests can have no model');

    return match(read)
      .with({ kind: 'waiting' }, (waiting) => ({
        kind: 'model' as const,
        provider: waiting.provider,
        text: waiting.text,
      }))
      .with({ kind: 'ready' }, async (chosen) => {
        if (role !== 'task' || chosen.isPriced) {
          return chosen;
        }

        const needsPrice = await needs.needsPrice(wired, asked.threadID);

        return needsPrice
          ? { kind: 'model' as const, provider: chosen.provider, text: UNPRICED_TEXT }
          : chosen;
      })
      .exhaustive();
  };
}
