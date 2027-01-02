import type { ShownChoice } from './types.ts';

// The choice to send for the model and the effort picked. The cache time and the pinned upstream of
// the current choice stay while the model and account do, because they belong to it.
export function buildChoice(
  current: ShownChoice | null,
  picked: Pick<ShownChoice, 'provider' | 'model' | 'effort' | 'connectionID'>,
): ShownChoice {
  const isSameModel =
    current?.provider === picked.provider &&
    current.model === picked.model &&
    current.connectionID === picked.connectionID;

  return isSameModel ? { ...current, effort: picked.effort } : { ...picked };
}
