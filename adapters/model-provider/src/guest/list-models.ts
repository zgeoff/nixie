import type { Api, Model } from '@earendil-works/pi-ai';
import type { Provider } from '@earendil-works/pi-ai/models';
import { createModels, getSupportedThinkingLevels } from '@earendil-works/pi-ai/models';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex';
import { openrouterProvider } from '@earendil-works/pi-ai/providers/openrouter';
import type { Effort, ListedModel } from '../types.ts';
import { toListedRates } from './to-listed-rates.ts';

// What the provider package knows of each model. It is the source of models.json, which the host
// reads, because only a guest runs the package.
export function listModels(): Readonly<Record<string, readonly ListedModel[]>> {
  return {
    anthropic: collectModels(anthropicProvider()),
    openai: collectModels(openaiProvider()),
    chatgpt: collectModels(openaiCodexProvider()),
    openrouter: collectModels(openrouterProvider()),
  };
}

function collectModels(provider: Provider): readonly ListedModel[] {
  const models = createModels();

  models.setProvider(provider);

  return models
    .getModels(provider.id)
    .map((model) => toListed(model))
    .toSorted((left, right) => left.name.localeCompare(right.name, 'en', { numeric: true }));
}

// The usual one first.
const EFFORTS = ['medium', 'low', 'high', 'xhigh', 'max'] as const satisfies readonly Effort[];

function toListed(model: Model<Api>): ListedModel {
  const levels = getSupportedThinkingLevels(model);
  const efforts = EFFORTS.filter((effort) => levels.includes(effort));

  return {
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,

    // a model that doesn't reason takes any effort and ignores it
    efforts: efforts.length === 0 ? ['medium'] : efforts,
    rates: toListedRates(model),
    ...(model.input.includes('image') ? {} : { pictures: null }),
  };
}
