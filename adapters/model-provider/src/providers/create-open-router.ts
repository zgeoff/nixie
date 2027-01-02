import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { readListedModels } from './read-listed-models.ts';
import type { ModelSource, PastedKey } from './types.ts';

const ROUTE = {
  api: 'anthropic-messages',
  baseURL: 'https://openrouter.ai/api',
  credential: { kind: 'openrouter_key' },
} as const;

// Every model goes through OpenRouter's Messages API.
export function createOpenRouter(): ModelSource<PastedKey> {
  return buildProvider<PastedKey>({
    id: 'openrouter',
    name: 'OpenRouter',
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: "Paste an API key. Make one in OpenRouter's settings, under Keys.",
      credentialName: 'API key',
    },
    models: readListedModels('openrouter'),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
    pickCredential: (choice) => ({
      kind: 'openrouter_key',
      ...(choice.upstream === undefined ? {} : { upstream: choice.upstream }),
    }),
    canPinUpstream: true,
  });
}
