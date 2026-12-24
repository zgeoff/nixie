import type { ModelChoice } from '@heynixie/agent';
import type { AddedEntry, AddedModel } from '../types.ts';

// The user's own entry for the model that a choice names.
export function findAdded(
  added: readonly AddedEntry[],
  choice: Pick<ModelChoice, 'provider' | 'model'>,
): AddedModel | undefined {
  return added.find((entry) => entry.provider === choice.provider && entry.id === choice.model)
    ?.model;
}
