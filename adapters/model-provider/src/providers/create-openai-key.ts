import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { readListedModels } from './read-listed-models.ts';
import type { ModelSource, PastedKey } from './types.ts';

const ROUTE = {
  api: 'openai-responses',
  baseURL: 'https://api.openai.com/v1',
  credential: { kind: 'api_key' },
} as const;

export function createOpenaiKey(): ModelSource<PastedKey> {
  return buildProvider<PastedKey>({
    id: 'openai-key',
    name: 'OpenAI API',
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: "Paste an API key. Make one in OpenAI's platform settings, under API keys.",
      credentialName: 'API key',
    },
    models: readListedModels('openai'),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
  });
}
