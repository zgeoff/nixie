import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { readListedModels } from './read-listed-models.ts';
import type { ModelSource, PastedKey } from './types.ts';

const ROUTE = {
  api: 'anthropic-messages',
  baseURL: 'https://api.anthropic.com',
  credential: { kind: 'api_key' },
} as const;

export function createAnthropicKey(): ModelSource<PastedKey> {
  return buildProvider<PastedKey>({
    id: 'anthropic-key',
    name: 'Anthropic API',
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: 'Paste an API key. Make one in the Claude Console, under API keys.',
      credentialName: 'API key',
    },
    models: readListedModels('anthropic'),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
  });
}
