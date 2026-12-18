import type { ModelUsage } from '@heynixie/agent';
import { makeUsagePricer } from '../host/make-usage-pricer.ts';
import type { Effort, ListedModel, ProviderProfile } from '../types.ts';

export interface ProviderSpec<Connect> {
  readonly id: string;
  readonly name: string;
  readonly connect: Connect;
  readonly models: readonly ListedModel[];

  // The address, the API and the credential's form, which no setting of the user's reaches.
  readonly route: Pick<ProviderProfile, 'api' | 'baseURL'>;
  readonly toCredential: (model: string) => ProviderProfile['credential'];
  readonly cacheLifetime?: ProviderProfile['cacheLifetime'];
}

export function buildProvider<Connect>(spec: ProviderSpec<Connect>) {
  const buildProfile = (model: string, effort: string): ProviderProfile => ({
    ...spec.route,
    credential: spec.toCredential(model),
    model,
    effort: parseEffort(effort),
    cacheLifetime: spec.cacheLifetime ?? 'short',
  });

  return {
    id: spec.id,
    name: spec.name,
    connect: spec.connect,
    models: spec.models.map((model) => toOffered(model)),
    buildProfile,
    price: (model: string, usage: ModelUsage): number | null => {
      const rates = spec.models.find((candidate) => candidate.id === model)?.rates ?? null;
      const pricer = makeUsagePricer(buildProfile(model, 'medium'), rates);

      return pricer?.(usage, { provider: spec.id, api: spec.route.api, model }) ?? null;
    },
  };
}

// Only efforts from the model's own list get here.
function parseEffort(effort: string): Effort {
  return effort === 'low' || effort === 'high' || effort === 'xhigh' ? effort : 'medium';
}

function toOffered(model: ListedModel) {
  const rates = model.rates;

  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    efforts: model.efforts,
    prices: rates === null ? null : { input: rates.input, output: rates.output },
  };
}
