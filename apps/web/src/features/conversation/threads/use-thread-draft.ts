import { use } from 'react';
import invariant from 'tiny-invariant';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';

export function useThreadDraft(threadID: string) {
  const kept = use(ThreadDraftsContext);

  invariant(kept !== null, 'The thread draft provider wraps the conversation pages.');

  return {
    draft: kept.drafts.get(threadID) ?? EMPTY_DRAFT,
    updateDraft: (change: (draft: Draft) => Draft) => {
      kept.update(threadID, change);
    },
  };
}
