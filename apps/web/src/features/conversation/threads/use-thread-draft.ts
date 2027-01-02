import { use, useLayoutEffect } from 'react';
import invariant from 'tiny-invariant';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';

export function useThreadDraft(
  threadID: ThreadID,
  membershipVersion?: number,

  // the other IDs that open the thread, such as a participant's inbox
  aliases: readonly string[] = [],
) {
  const kept = use(ThreadDraftsContext);

  invariant(kept !== null, 'The thread draft provider wraps the conversation pages.');

  const saved = kept.drafts.get(threadID);
  const pendingIDs = aliases.filter((id) => id !== threadID && kept.drafts.has(id));

  // You can type or start attaching a file before the history identifies the public thread, and leave
  // before it does.
  useLayoutEffect(() => {
    for (const id of pendingIDs) {
      kept.moveDraft(id, threadID, membershipVersion);
    }
  }, [kept, threadID, membershipVersion, pendingIDs]);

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
