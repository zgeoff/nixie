import type { ItemRefusal } from '../sends/change-refusal.ts';
import { DOC_TYPE } from './constants.ts';
import type { FileFacts } from './file-facts.ts';
import { pickFileType } from './pick-file-type.ts';

export function pickChangeRefusal(
  facts: Pick<FileFacts, 'isShared' | 'isTrashed' | 'mimeType'>,
  plannedAsShared: boolean,
): ItemRefusal | null {
  if (facts.isShared && (!plannedAsShared || facts.mimeType !== DOC_TYPE)) {
    return { kind: 'shared-file' };
  }

  if (facts.isTrashed) {
    return { kind: 'trashed-file' };
  }

  return facts.mimeType === DOC_TYPE || pickFileType(facts.mimeType) === 'text'
    ? null
    : { kind: 'unwritable-file' };
}
