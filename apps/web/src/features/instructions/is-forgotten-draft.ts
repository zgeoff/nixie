import type { TextDraft } from './types.ts';

// Whether an open editor holds only words that were forgotten since it opened: the text had a version
// then and has none now, and you changed nothing in it.
export function isForgottenDraft(draft: TextDraft, version: number | null): boolean {
  return draft.base !== null && version === null && draft.text === draft.start;
}
