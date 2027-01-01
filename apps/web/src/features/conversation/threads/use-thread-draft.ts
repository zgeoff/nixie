import { use } from 'react';
import invariant from 'tiny-invariant';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';

export function useThreadDraft(threadID: ThreadID, membershipVersion?: number) {
  const kept = use(ThreadDraftsContext);

  invariant(kept !== null, 'The thread draft provider wraps the conversation pages.');

  const saved = kept.drafts.get(threadID);

  return {
    newThreadChoices: kept.newThreadChoices,
    updateNewThreadChoices: kept.updateNewThreadChoices,
    draft: saved?.draft ?? EMPTY_DRAFT,
    draftMembershipVersion: saved?.membershipVersion ?? membershipVersion,
    updateDraft: (change: (draft: Draft) => Draft) => {
      kept.update(threadID, change, membershipVersion);
    },
  };
}
