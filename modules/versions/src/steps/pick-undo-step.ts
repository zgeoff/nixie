import { match } from 'ts-pattern';
import type { ChangeKind } from '../types.ts';

export interface UndoTarget {
  readonly kind: ChangeKind;
  readonly version: number;
  readonly flag: { readonly name: string; readonly on: boolean } | null;
  readonly isUndone: boolean;
  readonly isLatest: boolean;
  readonly isItemForgotten: boolean;
}

export type UndoStep =
  | { readonly kind: 'missing' }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'retire' }
  | { readonly kind: 'restore' }
  | { readonly kind: 'flag'; readonly name: string; readonly on: boolean }
  | { readonly kind: 'edit'; readonly toVersion: number };

// Undo reverses one change with a change of its own. A repeat answers with the item as it is, and a
// change that a later change followed is stale, so undo never reverses something you can't see.
export function pickUndoStep(target: UndoTarget | null): UndoStep {
  if (target === null || target.isItemForgotten) {
    return { kind: 'missing' };
  }

  if (target.isUndone) {
    return { kind: 'unchanged' };
  }

  if (!target.isLatest) {
    return { kind: 'stale' };
  }

  return match(target.kind)
    .returnType<UndoStep>()
    .with('write', 'restore', () => ({ kind: 'retire' }))
    .with('retire', () => ({ kind: 'restore' }))
    .with('flag', () => {
      const flag = target.flag;

      return flag === null ? { kind: 'missing' } : { kind: 'flag', name: flag.name, on: !flag.on };
    })
    .with('edit', () => ({ kind: 'edit', toVersion: target.version - 1 }))
    .exhaustive();
}
