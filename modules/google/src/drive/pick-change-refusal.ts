import type { ItemRefusal } from '../sends/change-refusal.ts';
import { DOC_TYPE } from './constants.ts';
import type { FileFacts } from './file-facts.ts';
import { pickFileType } from './pick-file-type.ts';

// Why the text of a file can't be replaced, or null when it can. A change of a shared file would reach
// everyone who can read it.
export function pickChangeRefusal(
  facts: Pick<FileFacts, 'isShared' | 'isTrashed' | 'mimeType'>,
): ItemRefusal | null {
  if (facts.isShared) {
    return { kind: 'shared-file' };
  }

  if (facts.isTrashed) {
    return { kind: 'trashed-file' };
  }

  return facts.mimeType === DOC_TYPE || pickFileType(facts.mimeType) === 'text'
    ? null
    : { kind: 'unwritable-file' };
}
