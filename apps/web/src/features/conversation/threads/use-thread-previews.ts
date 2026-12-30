import { useEffect, useState } from 'react';
import { pickWorkingLine } from '../../../system/live/pick-working-line.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { applyReopening, applyTurnPreview, emptyLiveConversation } from '../apply-turn-preview.ts';
import type { LiveConversation } from '../apply-turn-preview.ts';
import { pickRetryWait } from '../pick-retry-wait.ts';
import type { RetryWait } from '../types.ts';
import type { Participant } from './types.ts';

export interface InboxPreview {
  readonly live: LiveConversation;
  readonly retryWait: RetryWait | null;
  readonly line: string | null;
}

const emptyInbox: InboxPreview = { live: emptyLiveConversation, retryWait: null, line: null };

export function useThreadPreviews(
  participants: readonly Participant[],
): ReadonlyMap<string, InboxPreview> {
  const feed = useLiveFeed();
  const [previews, setPreviews] = useState<ReadonlyMap<string, InboxPreview>>(new Map());

  useEffect(() => {
    const ids = new Set(participants.map((participant) => participant.inboxID));

    setPreviews((current) => new Map([...current].filter(([id]) => ids.has(id))));

    return feed.subscribe((event) => {
      if (event.kind === 'opened') {
        setPreviews(
          (current) =>
            new Map(
              [...current].map(([id, preview]) => [
                id,
                { ...emptyInbox, live: applyReopening(preview.live) },
              ]),
            ),
        );

        return;
      }

      if (event.kind !== 'preview' || !ids.has(event.preview.threadID)) {
        return;
      }

      const id = event.preview.threadID;

      setPreviews((current) => {
        const previous = current.get(id) ?? emptyInbox;

        return new Map(current).set(id, {
          live: applyTurnPreview(previous.live, event.preview),
          retryWait: pickRetryWait(previous.retryWait, event, id),
          line: pickWorkingLine(previous.line, event, id),
        });
      });
    });
  }, [feed, participants]);

  return previews;
}
