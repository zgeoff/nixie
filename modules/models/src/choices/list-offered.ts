import type { AddedEntry, AddedModel, OfferedModel, Provider } from '../types.ts';
import { findAdded } from './find-added.ts';

export interface ShownModel extends OfferedModel {
  // Whether what it says is the user's own entry.
  readonly isYours: boolean;

  // Whether the shipped list has it too.
  readonly isListed: boolean;
}

// The models that a provider offers: its shipped list, with each entry of the user's in the place of
// the model it names, and the rest of their entries after it.
export function listOffered(
  provider: Pick<Provider<never>, 'id' | 'models'>,
  added: readonly AddedEntry[],
): readonly ShownModel[] {
  const listedIDs = new Set(provider.models.map((model) => model.id));

  const own = added.filter((entry) => entry.provider === provider.id && !listedIDs.has(entry.id));

  return [
    ...provider.models.map((model) => {
      const entry = findAdded(added, { provider: provider.id, model: model.id });

      return entry === undefined
        ? toShown(model, false, true)
        : toShown(toOffered(model.id, model.name, entry), true, true);
    }),
    ...own.map((entry) => toShown(toOffered(entry.id, entry.id, entry.model), true, false)),
  ];
}

function toShown(model: OfferedModel, isYours: boolean, isListed: boolean): ShownModel {
  return { ...model, isYours, isListed };
}

function toOffered(id: string, name: string, model: AddedModel): OfferedModel {
  return { ...model, id, name, prices: model.prices ?? null };
}
