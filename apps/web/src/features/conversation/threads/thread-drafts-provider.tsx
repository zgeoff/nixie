import type { ReactNode } from 'react';
import { useState } from 'react';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
import { ThreadDraftsContext } from './thread-drafts-context.ts';

interface ThreadDraftsProviderProps {
  readonly children: ReactNode;
}

export function ThreadDraftsProvider(props: ThreadDraftsProviderProps): ReactNode {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(() => new Map());

  return (
    <ThreadDraftsContext
      value={{
        drafts,
        update: (threadID, change) => {
          setDrafts((current) => {
            const next = new Map(current);

            const changed = change(current.get(threadID) ?? EMPTY_DRAFT);

            if (changed.text === '' && changed.files.length === 0) {
              next.delete(threadID);
            } else {
              next.set(threadID, changed);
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
