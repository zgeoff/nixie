import { isOneOf } from '@zgeoff/std';
import { EFFORTS } from '../constants.ts';
import { pickModelReach } from '../host/pick-model-reach.ts';
import type { Effort, ListedModel, ModelChoice, ProviderProfile } from '../types.ts';
import { buildUsageCost } from './build-usage-cost.ts';
import { toModelPrices } from './to-model-prices.ts';
import type { AddedModel, ModelSource, OfferedModel } from './types.ts';

interface ProviderSpec<Connect> {
  readonly id: string;
  readonly name: string;
  readonly connect: Connect;
  readonly models: readonly ListedModel[];

  // The day its prices were listed. Left out for prices that the user typed.
  readonly pricesFrom?: string;

  // The API, the address and the form of the credential, which no choice of the user's changes.
  readonly route: Pick<ProviderProfile, 'api' | 'baseURL' | 'credential'>;
  readonly pickCredential?: (choice: ModelChoice) => ProviderProfile['credential'];
  readonly canPinUpstream?: true;
  readonly isPlan?: true;
  readonly unlisted?: ProviderProfile['unlisted'];
  readonly maxTokens?: number;
}

export function buildProvider<Connect>(spec: ProviderSpec<Connect>): ModelSource<Connect> {
  const rates = new Map(spec.models.map((model) => [model.id, model.rates]));

  return {
    id: spec.id,
    name: spec.name,
    connect: spec.connect,
    reaches: pickModelReach(spec.route),
    models: spec.models.map(toOffered),
    ...(spec.canPinUpstream === undefined ? {} : { canPinUpstream: spec.canPinUpstream }),
    ...(spec.isPlan === undefined ? {} : { isPlan: spec.isPlan }),
    buildProfile: (choice, added) => ({
      ...spec.route,
      ...(spec.pickCredential === undefined ? {} : { credential: spec.pickCredential(choice) }),
      model: choice.model,
      effort: parseEffort(choice.effort),
      cacheLifetime: choice.cacheFor === 'hour' ? 'long' : 'short',
      ...pickUnlisted(spec, choice.model, added),
      ...(spec.maxTokens === undefined ? {} : { maxTokens: spec.maxTokens }),
    }),
    ...(spec.pricesFrom === undefined ? {} : { pricesFrom: spec.pricesFrom }),
    findPrice: (model, usage, added) => {
      const found = added === undefined ? (rates.get(model) ?? null) : toModelPrices(added.prices);

      return found === null ? null : buildUsageCost(usage, found);
    },
  };
}

function toOffered(model: ListedModel): OfferedModel {
  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    efforts: model.efforts,
    prices: model.rates,
    ...(model.pictures === undefined ? {} : { pictures: model.pictures }),
    ...(model.canLoadTools === undefined ? {} : { canLoadTools: model.canLoadTools }),
  };
}

// A choice only holds an effort that its model lists, so the usual one stands in for none here.
function parseEffort(effort: string): Effort {
  return isOneOf(effort, EFFORTS) ? effort : 'medium';
}

// Only the user or the deployment can say how much a model holds that the provider package lacks. The
// package knows the rest of them better.
function pickUnlisted(
  spec: Pick<ProviderSpec<unknown>, 'models' | 'unlisted'>,
  model: string,
  added: AddedModel | undefined,
): Pick<ProviderProfile, 'unlisted'> {
  const isKnown = spec.unlisted === undefined && spec.models.some((listed) => listed.id === model);

  if (added !== undefined && !isKnown) {
    return { unlisted: { contextWindow: added.contextWindow } };
  }

  return spec.unlisted === undefined ? {} : { unlisted: spec.unlisted };
}
