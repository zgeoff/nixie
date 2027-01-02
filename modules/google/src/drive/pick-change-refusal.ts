import type { ItemRefusal } from '../sends/change-refusal.ts';
import { DOC_TYPE } from './constants.ts';
import type { FileFacts } from './file-facts.ts';
import { pickFileType } from './pick-file-type.ts';
import { pickMoveRefusal } from './pick-move-refusal.ts';

export function pickChangeRefusal(
  facts: Pick<FileFacts, 'isShared' | 'isTrashed' | 'mimeType'>,
  plannedAsShared: boolean,
): ItemRefusal | null {
  const refusal = pickMoveRefusal(facts, plannedAsShared);

  if (refusal !== null) {
    return refusal;
  }

  return facts.mimeType === DOC_TYPE || pickFileType(facts.mimeType) === 'text'
    ? null
    : { kind: 'unwritable-file' };
}
