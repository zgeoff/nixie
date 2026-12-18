import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { chatGPTSignIn } from './chatgpt-sign-in.ts';
import { readListedModels } from './read-listed-models.ts';

export function chatgptPlan() {
  return buildProvider({
    id: 'chatgpt-plan',
    name: 'ChatGPT plan',
    connect: {
      kind: 'code' as const,
      sites: buildSites('https://chatgpt.com', 'authorization'),
      ...chatGPTSignIn,
    },
    models: readListedModels('chatgpt'),
    route: { api: 'openai-responses', baseURL: 'https://chatgpt.com/backend-api' },

    // The package wants an account in its stand-in token. The request drops it, because OpenAI reads the
    // account from the real one.
    toCredential: () => ({ kind: 'chatgpt_plan', accountID: 'stand-in', planType: 'stand-in' }),
  });
}
