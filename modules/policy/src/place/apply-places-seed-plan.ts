import type { PlaceRef } from './read-place-refs';
import type { PlacesSeedPlan } from './types';

// The marked entries of the directory after the plan, by ID.
export function applyPlacesSeedPlan(
  refs: readonly PlaceRef[],
  plan: PlacesSeedPlan,
): readonly PlaceRef[] {
  const removed = new Set(plan.removes);

  return [
    ...refs.filter((ref) => !removed.has(ref.placeID)),
    ...plan.adds.flatMap((add) =>
      add.mark === null ? [] : [{ placeID: add.placeID, mark: add.mark }],
    ),
  ];
}
