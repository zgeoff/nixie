import type { AddedEntry, OfferedModel, Provider } from '../types.ts';

export interface ShownModel extends OfferedModel {
  // Whether the user typed it in.
  readonly isYours: boolean;
}

// The models that a provider offers: its shipped list, then what the user typed in.
export function listOffered(
  provider: Pick<Provider<never>, 'id' | 'models'>,
  added: readonly AddedEntry[],
): readonly ShownModel[] {
  const own = added.filter((entry) => entry.provider === provider.id);

  return [
    ...provider.models.map((model) => toShownModel(model, false)),
    ...own.map((entry) =>
      toShownModel(
        { ...entry.model, id: entry.id, name: entry.id, prices: entry.model.prices ?? null },
        true,
      ),
    ),
  ];
}

function toShownModel(model: OfferedModel, isYours: boolean): ShownModel {
  return { ...model, isYours };
}
