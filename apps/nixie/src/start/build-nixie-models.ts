import {
  createAnthropicKey,
  createChatgptPlan,
  createClaudePlan,
  createOpenRouter,
  createOpenaiKey,
} from '@heynixie/model-provider';
import type { ProviderProfile } from '@heynixie/model-provider';
import { createModels } from '@heynixie/models';
import type { ModelsOptions, RequestCopies } from '@heynixie/models';

// The models feature over every provider nixie ships with, then the deployment's own.
export function buildNixieModels(
  deployment: Partial<ModelsOptions<ProviderProfile>> | null,
  copies: RequestCopies | null,
) {
  const first = deployment?.first;

  return createModels<ProviderProfile>({
    providers: [
      createClaudePlan(),
      createChatgptPlan(),
      createAnthropicKey(),
      createOpenaiKey(),
      createOpenRouter(),
      ...(deployment?.providers ?? []),
    ],
    ...(first === undefined ? {} : { first }),
    ...(copies === null ? {} : { copies }),
  });
}
