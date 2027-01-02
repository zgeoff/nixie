import { use, useLayoutEffect } from 'react';
import invariant from 'tiny-invariant';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';

export function useThreadDraft(
  threadID: ThreadID,
  membershipVersion?: number,
  linkedThreadID = threadID,
) {
  const kept = use(ThreadDraftsContext);

  invariant(kept !== null, 'The thread draft provider wraps the conversation pages.');

  const saved = kept.drafts.get(threadID);
  const pending = kept.drafts.get(linkedThreadID);

  // You can type or start attaching a file before the history identifies the public thread.
  useLayoutEffect(() => {
    if (linkedThreadID !== threadID && pending !== undefined) {
      kept.moveDraft(linkedThreadID, threadID, membershipVersion);
    }
  }, [kept, linkedThreadID, threadID, membershipVersion, pending]);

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
