import type { Api, Model } from '@earendil-works/pi-ai';
import type { Provider } from '@earendil-works/pi-ai/models';
import { createModels, getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import type { Effort, ListedModel, ModelPrices } from '../types.ts';

// What the provider package knows of each model. A request can only go to a model on this list, so it is
// also the whole choice, and nobody types a window or a price. It is the source of models.json, which the
// host reads, because only a guest runs the package.
export function listModels() {
  return {
    anthropic: listOf(anthropicProvider()),
    openai: listOf(openaiProvider()),
    chatgpt: listOf(openaiCodexProvider()),
    openrouter: listOf(openrouterProvider()),
  };
}

function listOf(provider: Provider): readonly ListedModel[] {
  const models = createModels();

  models.setProvider(provider);

  return models
    .getModels(provider.id)
    .map((model) => toListed(model))
    .toSorted((left, right) => left.name.localeCompare(right.name, 'en', { numeric: true }));
}

// The usual one first.
const EFFORTS = ['medium', 'low', 'high', 'xhigh'] as const satisfies readonly Effort[];

function toListed(model: Model<Api>): ListedModel {
  const rates = toRates(model);
  const levels = getSupportedThinkingLevels(model);
  const efforts = EFFORTS.filter((effort) => levels.includes(effort));

  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,

    // A model that doesn't reason takes any effort and ignores it.
    efforts: efforts.length === 0 ? ['medium'] : efforts,
    rates,
  };
}

// A router that bills each request at some other model's price lists -1.
function toRates(model: Model<Api>): ModelPrices | null {
  const cost = model.cost;

  if (cost.input < 0 || cost.output < 0) {
    return null;
  }

  const tier = cost.tiers?.at(0);

  return {
    ...toPriceRates(cost),
    ...(tier === undefined
      ? {}
      : { longPrompt: { ...toPriceRates(tier), overTokens: tier.inputTokensAbove } }),
  };
}

interface Cost {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

// The package prices an hour's cache write at twice the input, as the Messages API charges it.
function toPriceRates(cost: Cost) {
  return {
    input: cost.input,
    cacheWrite: cost.cacheWrite,
    cacheWrite1h: cost.input * 2,
    cachedInput: cost.cacheRead,
    output: cost.output,
  };
}
