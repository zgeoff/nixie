import { isOneOf } from '@zgeoff/std';
import { EFFORTS } from '../constants.ts';
import type { ListedModel } from '../types.ts';
import list from './models.json' with { type: 'json' };

interface RawModel extends Omit<ListedModel, 'efforts' | 'pictures'> {
  readonly efforts: readonly string[];
  readonly pictures?: null;
}

// The models of one provider that a request can go to, as models.json holds them.
export function readListedModels(name: keyof typeof list): readonly ListedModel[] {
  const models: readonly RawModel[] = list[name];

  return models.map((model) => toListedModel(model));
}

function toListedModel(model: RawModel): ListedModel {
  return { ...model, efforts: model.efforts.filter((effort) => isOneOf(effort, EFFORTS)) };
}
