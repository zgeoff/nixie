import type { ReactNode } from 'react';
import { useState } from 'react';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';
import type { NewThreadChoices, ThreadDraft } from './types.ts';

interface ThreadDraftsProviderProps {
  readonly children: ReactNode;
}

export function ThreadDraftsProvider(props: ThreadDraftsProviderProps): ReactNode {
  const [newThreadChoices, updateNewThreadChoices] = useState<NewThreadChoices>({
    agentID: '',
    model: '',
  });

  const [drafts, setDrafts] = useState<ReadonlyMap<string, ThreadDraft>>(() => new Map());

  return (
    <ThreadDraftsContext
      value={{
        newThreadChoices,
        updateNewThreadChoices,
        drafts,
        update: (threadID, change, membershipVersion) => {
          setDrafts((current) => {
            const next = new Map(current);

            const previous = current.get(threadID);
            const changed = change(previous?.draft ?? EMPTY_DRAFT);

            if (changed.text === '' && changed.files.length === 0) {
              next.delete(threadID);
            } else {
              next.set(threadID, {
                draft: changed,
                membershipVersion: previous?.membershipVersion ?? membershipVersion,
              });
            }

            return next;
          });
        },
      }}
    >
      {props.children}
    </ThreadDraftsContext>
  );
}
