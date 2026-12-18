import { buildPaste } from './build-paste.ts';
import { buildProvider } from './build-provider.ts';
import { readListedModels } from './read-listed-models.ts';

export function openaiKey() {
  return buildProvider({
    id: 'openai-key',
    name: 'OpenAI API',
    connect: buildPaste(
      'https://api.openai.com',
      'authorization',
      "a key from OpenAI's platform settings.",
    ),
    models: readListedModels('openai'),
    route: { api: 'openai-responses', baseURL: 'https://api.openai.com/v1' },
    toCredential: () => ({ kind: 'api_key' }),
  });
}
