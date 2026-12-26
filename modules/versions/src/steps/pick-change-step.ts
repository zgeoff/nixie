import { match } from 'ts-pattern';

export interface ItemFacts {
  readonly version: number;
  readonly isRetired: boolean;
  readonly isForgotten: boolean;
}

export type ChangeRequest =
  | { readonly kind: 'edit'; readonly isSameBody: boolean }
  | { readonly kind: 'retire' }
  | { readonly kind: 'restore' }
  | { readonly kind: 'flag'; readonly isOn: boolean; readonly on: boolean };

export type ChangeStep = 'missing' | 'stale' | 'unchanged' | 'apply';

// A change names the version it read, so a change made from a stale read never lands. A change
// that would leave the item as it is makes no event.
export function pickChangeStep(
  item: ItemFacts | null,
  base: number,
  request: ChangeRequest,
): ChangeStep {
  if (item === null || item.isForgotten) {
    return 'missing';
  }

  if (item.version !== base) {
    return 'stale';
  }

  const isUnchanged = match(request)
    .with({ kind: 'edit' }, (edit) => edit.isSameBody)
    .with({ kind: 'retire' }, () => item.isRetired)
    .with({ kind: 'restore' }, () => !item.isRetired)
    .with({ kind: 'flag' }, (flag) => flag.isOn === flag.on)
    .exhaustive();

  return isUnchanged ? 'unchanged' : 'apply';
}
