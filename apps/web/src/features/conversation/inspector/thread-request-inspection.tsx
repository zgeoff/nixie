import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { useWebModules } from '../../../system/modules/use-web-modules.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { isModelMessage } from '../is-model-message.ts';
import type { Turn } from '../turns/types.ts';
import type { Message, ThreadID } from '../types.ts';
import { makeInspectionReader } from './make-inspection-reader.ts';
import { RequestInspection } from './request-inspection.tsx';

interface ThreadRequestInspectionProps {
  readonly agentLabel?: string | undefined;
  readonly children: ReactNode;
  readonly inboxes: ReadonlyMap<string, string>;
  readonly labels: ReadonlyMap<string, string>;
  readonly messages: readonly Message[];
  readonly revision: number;
  readonly threadID: ThreadID;
  readonly turns: readonly Turn[];
}

const turnOutcomes = {
  finished: { label: 'Silent', text: 'This turn ended silently.' },
  failed: { label: 'Failed', text: 'This turn failed.' },
  interrupted: { label: 'Interrupted', text: 'This turn was interrupted.' },
  limit: { label: 'Request limit', text: 'This turn reached its request limit.' },
} satisfies Record<NonNullable<Turn['outcome']>, { label: string; text: string }>;

export function ThreadRequestInspection(props: ThreadRequestInspectionProps): ReactNode {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const inspector = useWebModules().find((module) => module.readModelInspection !== undefined);
  const readModelInspection = inspector?.readModelInspection;
  const [revision, setRevision] = useState(0);

  const read = useMemo(
    () =>
      makeInspectionReader(
        nixie.client,
        (selection, signal) =>
          readModelInspection?.(nixie, selection, signal) ?? Promise.resolve(null),
      ),
    [nixie, readModelInspection],
  );

  useEffect(
    () =>
      inspector === undefined
        ? undefined
        : feed.subscribe((live) => {
            if (
              live.kind === 'opened' ||
              (live.kind === 'event' &&
                (live.event.erased ||
                  live.event.eventKind === ERASED_EVENT_KIND ||
                  live.event.eventKind === 'conversation.membership-closed' ||
                  inspector.shouldRefreshInspection?.(live.event) === true))
            ) {
              setRevision((current) => current + 1);
            }
          }),
    [feed, inspector],
  );

  if (readModelInspection === undefined) {
    return props.children;
  }

  const latestReply = props.messages.findLast(
    (message) => message.state === 'present' && isModelMessage(message),
  );

  return (
    <RequestInspection
      threadID={props.threadID}
      latestReplyID={latestReply?.messageID ?? null}
      messages={props.messages}
      read={read}
      revision={revision + props.revision}
      turns={props.turns.flatMap((turn) => {
        if (turn.outcome === null || turn.replyID !== null || turn.lastRequestID === undefined) {
          return [];
        }

        const outcome = turnOutcomes[turn.outcome];

        const date = new Date(turn.startedAtMs).toLocaleString();

        const inboxID = props.inboxes.get(turn.turnID);

        const agent =
          (inboxID === undefined ? undefined : props.labels.get(inboxID)) ?? props.agentLabel;

        const label = [agent, outcome.label, date].filter(Boolean).join(' · ');

        return [
          { turnID: turn.turnID, requestID: turn.lastRequestID, label, outcome: outcome.text },
        ];
      })}
    >
      {props.children}
    </RequestInspection>
  );
}
