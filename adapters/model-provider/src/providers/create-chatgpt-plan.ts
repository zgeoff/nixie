import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { createChatgptSignIn } from './create-chatgpt-sign-in.ts';
import { readListedModels } from './read-listed-models.ts';
import type { CodeSignIn, ModelSource } from './types.ts';

// The provider package wants an account in its stand-in token. The request drops it, because OpenAI
// reads the account from the real token.
const ROUTE = {
  api: 'openai-responses',
  baseURL: 'https://chatgpt.com/backend-api/codex',
  credential: { kind: 'chatgpt_plan', accountID: 'stand-in', planType: 'stand-in' },
} as const;

export function createChatgptPlan(): ModelSource<CodeSignIn> {
  return buildProvider<CodeSignIn>({
    id: 'chatgpt-plan',
    name: 'ChatGPT plan',
    isPlan: true,
    connect: createChatgptSignIn(buildSites(ROUTE)),
    models: readListedModels('chatgpt'),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
  });
}
