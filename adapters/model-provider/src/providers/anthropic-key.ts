import { buildPaste } from './build-paste.ts';
import { buildProvider } from './build-provider.ts';
import { readListedModels } from './read-listed-models.ts';
import type { CacheOptions } from './types.ts';

export function anthropicKey(options: CacheOptions = {}) {
  return buildProvider({
    ...options,
    id: 'anthropic-key',
    name: 'Anthropic API',
    connect: buildPaste('https://api.anthropic.com', 'x-api-key', 'a key from the Claude Console.'),
    models: readListedModels('anthropic'),
    route: { api: 'anthropic-messages', baseURL: 'https://api.anthropic.com' },
    toCredential: () => ({ kind: 'api_key' }),
  });
}
