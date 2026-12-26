import type { TextDraft } from './types.ts';

interface TextNow {
  readonly versions?:
    | readonly { readonly version: number; readonly atMs: number; readonly isForgotten: boolean }[]
    | undefined;
  readonly version: number | null;

  // your words in force, or null for none
  readonly words: string | null;
}

// Whether an open editor in which you changed nothing may hold only forgotten words. After a forget
// the versions start again from 1, so words written since can have any version, and look the same as an
// ordinary change. The editor closes on both, because you lose nothing that you wrote.
export function isForgottenDraft(draft: TextDraft, now: TextNow): boolean {
  if (draft.base === null || draft.text !== draft.start) {
    return false;
  }

  const source = draft.source;

  if (
    source !== undefined &&
    now.versions !== undefined &&
    !now.versions.some(
      (version) =>
        version.version === source.version && version.atMs === source.atMs && !version.isForgotten,
    )
  ) {
    return true;
  }

  return now.version === null || now.version < draft.base || now.words !== draft.yours;
}
