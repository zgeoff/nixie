import type { ShownChoice, ShownModel, ShownProvider } from './types.ts';

export interface FoundModel {
  readonly provider: ShownProvider;
  readonly model: ShownModel;
}

// The model that a choice names, or null when its provider no longer offers it.
export function findShownModel(
  providers: readonly ShownProvider[],
  choice: Pick<ShownChoice, 'provider' | 'model'>,
): FoundModel | null {
  const provider = providers.find((candidate) => candidate.id === choice.provider);
  const model = provider?.models.find((candidate) => candidate.id === choice.model);

  return provider === undefined || model === undefined ? null : { provider, model };
}
