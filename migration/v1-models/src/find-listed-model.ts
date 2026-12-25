import {
  createAnthropicKey,
  createClaudePlan,
  createOpenRouter,
  createOpenaiKey,
} from '@heynixie/model-provider';

const PROVIDERS = [createAnthropicKey(), createClaudePlan(), createOpenaiKey(), createOpenRouter()];

// The model as nixie's shipped list has it, or null for one that the list lacks.
export function findListedModel(
  provider: string,
  model: string,
): { readonly contextWindow: number; readonly efforts: readonly string[] } | null {
  const source = PROVIDERS.find((candidate) => candidate.id === provider);

  return source?.models.find((candidate) => candidate.id === model) ?? null;
}
