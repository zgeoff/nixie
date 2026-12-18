import type { Effort, ListedModel } from '../types.ts';
import list from './models.json' with { type: 'json' };

export type ModelList = keyof typeof list;

// A list of models.json, which a test holds to the provider package. Only that package says which models
// a request can go to.
export function readListedModels(name: ModelList): readonly ListedModel[] {
  return list[name].map((model) => ({
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    efforts: model.efforts.filter((effort) => isEffort(effort)),
    rates: model.rates,
  }));
}

function isEffort(value: string): value is Effort {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'xhigh';
}
