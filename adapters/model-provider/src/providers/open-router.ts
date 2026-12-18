import { buildPaste } from './build-paste.ts';
import { buildProvider } from './build-provider.ts';
import { readListedModels } from './read-listed-models.ts';

export interface OpenRouterOptions {
  // v1's provider_pin: the one endpoint that may answer for a model, such as
  // { 'orchard/pear-1': 'greenhouse/fp8' }. Left out, OpenRouter picks one.
  readonly endpoints?: Readonly<Record<string, string>>;
}

// Every model goes through OpenRouter's Messages API, as in v1.
export function openRouter(options: OpenRouterOptions = {}) {
  return buildProvider({
    id: 'openrouter',
    name: 'OpenRouter',
    connect: buildPaste(
      'https://openrouter.ai',
      'authorization',
      "a key from OpenRouter's settings.",
    ),
    models: readListedModels('openrouter'),
    route: { api: 'anthropic-messages', baseURL: 'https://openrouter.ai/api' },
    toCredential: (model) => {
      const endpoint = options.endpoints?.[model];

      return { kind: 'openrouter_key', ...(endpoint === undefined ? {} : { endpoint }) };
    },
  });
}
