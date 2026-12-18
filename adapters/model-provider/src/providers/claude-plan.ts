import { buildPaste } from './build-paste.ts';
import { buildProvider } from './build-provider.ts';
import { readListedModels } from './read-listed-models.ts';
import type { CacheOptions } from './types.ts';

export function claudePlan(options: CacheOptions = {}) {
  return buildProvider({
    ...options,
    id: 'claude-plan',
    name: 'Claude plan',
    connect: buildPaste(
      'https://api.anthropic.com',
      'authorization',
      'the token that the command `claude setup-token` prints. It lasts a year.',
    ),
    models: readListedModels('anthropic'),
    route: { api: 'anthropic-messages', baseURL: 'https://api.anthropic.com' },
    toCredential: () => ({ kind: 'claude_plan' }),
  });
}
