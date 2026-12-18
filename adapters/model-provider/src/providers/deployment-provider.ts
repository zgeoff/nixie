import type { ListedModel, ProviderProfile } from '../types.ts';
import { buildProvider } from './build-provider.ts';
import { readListedModels } from './read-listed-models.ts';

export interface DeploymentProviderOptions {
  readonly profile: ProviderProfile;
  readonly contextWindow: number;
}

// The address in the deployment's own settings, such as a gateway or a model on the user's hardware. The
// harness holds its credential, if it has one, so there is nothing to connect. It offers the models of
// its API, and the one that the settings name.
export function deploymentProvider(options: DeploymentProviderOptions) {
  const profile = options.profile;
  const list = profile.api === 'anthropic-messages' ? 'anthropic' : 'openai';
  const listed = readListedModels(list);
  const known = listed.find((model) => model.id === profile.model);

  // The settings' window wins, since a smaller one compacts earlier.
  const first: ListedModel = {
    id: profile.model,
    name: known?.name ?? profile.model,
    contextWindow: options.contextWindow,
    efforts: known?.efforts ?? ['medium', 'low', 'high', 'xhigh'],
    rates: known?.rates ?? null,
  };

  return buildProvider({
    id: 'deployment',
    name: "nixie's own settings",
    connect: { kind: 'none' } as const,
    models: [first, ...listed.filter((model) => model !== known)],
    route: { api: profile.api, baseURL: profile.baseURL },
    toCredential: () => profile.credential,
    cacheLifetime: profile.cacheLifetime,
  });
}
