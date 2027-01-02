import { createContext } from 'react';
import type { Draft } from '../composer/types.ts';
import type { ThreadID } from '../types.ts';
import type { NewThreadChoices, ThreadDraft } from './types.ts';

export const ThreadDraftsContext = createContext<{
  readonly newThreadChoices: NewThreadChoices;
  readonly updateNewThreadChoices: (choices: NewThreadChoices) => void;
  readonly drafts: ReadonlyMap<string, ThreadDraft>;
  readonly moveDraft: (from: ThreadID, to: ThreadID, membershipVersion: number | undefined) => void;
  readonly update: (
    threadID: ThreadID,
    change: (draft: Draft) => Draft,
    membershipVersion: number | undefined,
  ) => void;
} | null>(null);
