import type { TextDraft } from './types.ts';

interface TextNow {
  readonly version: number | null;

  // your words in force, or null for none
  readonly words: string | null;
}

// Whether an open editor holds only words that were forgotten since it opened, and you changed nothing
// in it. After a forget the versions start again from 1, so words written since can have a lower
// version, or the same one with other words.
export function isForgottenDraft(draft: TextDraft, now: TextNow): boolean {
  if (draft.base === null || draft.text !== draft.start) {
    return false;
  }

  return (
    now.version === null ||
    now.version < draft.base ||
    (now.version === draft.base && now.words !== draft.yours)
  );
}
