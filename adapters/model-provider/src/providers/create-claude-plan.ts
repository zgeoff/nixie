import { buildProvider } from './build-provider.ts';
import { buildSites } from './build-sites.ts';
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
    connect: {
      kind: 'paste',
      sites: buildSites(ROUTE),
      asks: 'Paste the token that the command `claude setup-token` prints. It lasts a year.',
    },
    models: readListedModels('anthropic'),
    route: ROUTE,
  });
}
