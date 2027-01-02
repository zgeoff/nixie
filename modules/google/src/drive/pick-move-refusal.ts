import type { ItemRefusal } from '../sends/change-refusal.ts';
import type { FileFacts } from './file-facts.ts';

// Why a file can't take the change that its plan holds, whatever its type.
export function pickMoveRefusal(
  facts: Pick<FileFacts, 'isShared' | 'isTrashed'>,
  plannedAsShared: boolean,
): ItemRefusal | null {
  if (facts.isShared && !plannedAsShared) {
    return { kind: 'shared-file' };
  }

  return facts.isTrashed ? { kind: 'trashed-file' } : null;
}
