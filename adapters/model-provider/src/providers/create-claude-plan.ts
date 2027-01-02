import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
import { PRICES_FROM } from './constants.ts';
import { readListedModels } from './read-listed-models.ts';
import type { ModelSource, PastedKey } from './types.ts';

const ROUTE = {
  api: 'anthropic-messages',
  baseURL: 'https://api.anthropic.com',
  credential: { kind: 'claude_plan' },
} as const;

export function createClaudePlan(): ModelSource<PastedKey> {
  return buildProvider<PastedKey>({
    id: 'claude-plan',
    name: 'Claude plan',
    isPlan: true,
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: 'Paste the token that the command `claude setup-token` prints. It lasts a year.',
      credentialName: 'token',
    },
    models: readListedModels('anthropic'),
    pricesFrom: PRICES_FROM,
    route: ROUTE,
  });
}
