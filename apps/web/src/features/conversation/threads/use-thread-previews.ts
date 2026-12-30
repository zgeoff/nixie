import { use, useEffect, useState } from 'react';
import { pickWorkingLine } from '../../../system/live/pick-working-line.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { applyReopening, applyTurnPreview, emptyLiveConversation } from '../apply-turn-preview.ts';
import type { LiveConversation } from '../apply-turn-preview.ts';
import { LiveTurnsContext } from '../live-turns-context.ts';
import type { RetryWait } from '../types.ts';
import type { Participant } from './types.ts';

interface StreamedPreview {
  readonly live: LiveConversation;
  readonly line: string | null;
}

export interface InboxPreview extends StreamedPreview {
  readonly retryWait: RetryWait | null;
}

const emptyInbox: StreamedPreview = { live: emptyLiveConversation, line: null };

export function useThreadPreviews(
  participants: readonly Participant[],
): ReadonlyMap<string, InboxPreview> {
  const feed = useLiveFeed();
  const liveTurns = use(LiveTurnsContext);
  const [previews, setPreviews] = useState<ReadonlyMap<string, StreamedPreview>>(new Map());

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
          line: pickWorkingLine(previous.line, event, id),
        });
      });
    });
  }, [feed, participants]);

  // The page may have opened after the stream told of the turn.
  return new Map(
    participants.map((participant) => {
      const id = participant.inboxID;
      const streamed = previews.get(id) ?? emptyInbox;
      const turnID = liveTurns.get(id)?.turnID ?? null;
      const opened = turnID === null ? null : { turnID, text: '', calls: [] };

      return [
        id,
        {
          ...streamed,
          live: { ...streamed.live, turn: streamed.live.turn ?? opened },
          retryWait: liveTurns.get(id)?.retryWait ?? null,
        },
      ];
    }),
  );
}
