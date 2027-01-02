import type { ReactNode } from 'react';
import { useState } from 'react';
import { EMPTY_DRAFT } from '../composer/constants.ts';
import type { Draft } from '../composer/types.ts';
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
        moveDraft: (from, to, membershipVersion) => {
          setDrafts((current) => {
            const pending = current.get(from);

            if (pending === undefined) {
              return current;
            }

            const saved = current.get(to);

            const next = new Map(current);

            next.delete(from);

            next.set(to, {
              draft: saved === undefined ? pending.draft : appendDraft(saved.draft, pending.draft),
              membershipVersion:
                saved?.membershipVersion ?? pending.membershipVersion ?? membershipVersion,
            });

            return next;
          });
        },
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

// Keep the unsent draft and the provenance of pasted text when the link opens over an existing draft.
function appendDraft(saved: Draft, pending: Draft): Draft {
  const separator = saved.text === '' || pending.text === '' ? '' : '\n';
  const offset = saved.text.length + separator.length;

  return {
    text: saved.text + separator + pending.text,
    files: [...saved.files, ...pending.files],
    spans: [
      ...saved.spans,
      ...pending.spans.map((span) => ({
        ...span,
        start: span.start + offset,
        end: span.end + offset,
      })),
    ],
  };
}
