import type { ReactNode } from 'react';
import { Fragment } from 'react';
import { css } from '../../styled-system/css';
import type { Actors } from '../../system/actors/use-actors.ts';
import type { ModuleTimelineNotes } from '../../system/modules/use-module-timeline-notes.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { UnsentItem } from '../../system/unsent/unsent-item.tsx';
import { formatTurnActivity } from './format-turn-activity.ts';
import { MessageItem } from './message-item.tsx';
import { pickPostedMessageID } from './pick-posted-message-id.ts';
import { placeTimelineNotes } from './place-timeline-notes.ts';
import { TurnSummary } from './turn-summary.tsx';
import type { EndedTurn, Message, TurnPreview } from './types.ts';

export interface ConversationListProps {
  readonly messages: readonly Message[];
  readonly notes: ModuleTimelineNotes['sets'];
  readonly actors: Actors;
  readonly endedTurns: readonly EndedTurn[];
  readonly turn: TurnPreview | null;
  readonly entries: readonly UnsentEntry[];
  readonly isWorking: boolean;

  // the turn waits to try its model again, which a notice below says
  readonly isWaiting: boolean;
  readonly onSend: (clientActionID: string) => void;
  readonly onDiscard: (clientActionID: string) => void;
  readonly onForgotten: (messageID: string) => void;
}

const column = {
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingInline: '4',
  width: 'full',
} as const;

const list = {
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  paddingBlock: '4',
} as const;

const spinner = css({
  animation: 'spin',
  borderColor: 'border',
  borderRadius: 'full',
  borderTopColor: 'textMuted',
  borderWidth: '2px',
  display: 'block',
  flexShrink: '0',
  height: '4',
  width: '4',
  _motionReduce: { animation: 'none' },
});

const preview = css({ color: 'textMuted' });

export function ConversationList(props: ConversationListProps): ReactNode {
  const shown = new Set(props.messages.map((message) => message.messageID));

  const unshown = props.entries.filter((entry) => {
    const messageID = pickPostedMessageID(entry);

    return messageID === null || !shown.has(messageID);
  });

  const placed = new Set(props.endedTurns.map((turn) => turn.afterMessageID));

  const activity = props.isWaiting ? null : formatTurnActivity(props.turn);

  const notePlacements = props.notes.map((set) => ({
    set,
    placement: placeTimelineNotes(props.messages, set.notes, props.actors.youID),
  }));

  return (
    <>
      <ol aria-label="Conversation" className={css(column, list)}>
        {props.endedTurns
          .filter((turn) => turn.afterMessageID === null || !shown.has(turn.afterMessageID))
          .map((turn) => (
            <TurnSummary key={turn.turnID} turn={turn} />
          ))}
        {props.messages.map((message) => (
          <Fragment key={message.messageID}>
            <MessageItem actors={props.actors} message={message} onForgotten={props.onForgotten} />
            {placed.has(message.messageID)
              ? props.endedTurns
                  .filter((turn) => turn.afterMessageID === message.messageID)
                  .map((turn) => <TurnSummary key={turn.turnID} turn={turn} />)
              : null}
            {notePlacements.map((setPlacement) => {
              const notes = setPlacement.placement.get(message.messageID) ?? [];

              return notes.length === 0 ? null : (
                <Fragment key={setPlacement.set.module}>{setPlacement.set.render(notes)}</Fragment>
              );
            })}
          </Fragment>
        ))}
        {unshown.map((entry) => (
          <UnsentItem
            entry={entry}
            key={entry.message.clientActionID}
            onDiscard={props.onDiscard}
            onSend={props.onSend}
          />
        ))}
        {props.turn === null || props.turn.text === '' ? null : (
          <li aria-label="nixie is writing" className={preview}>
            <strong className={css({ display: 'block', fontWeight: 'semibold' })}>nixie</strong>
            <ReplyText text={props.turn.text} />
          </li>
        )}
      </ol>
      <div
        className={css(column, { alignItems: 'center', display: 'flex', gap: '2', height: '6' })}
      >
        {props.isWorking ? (
          <>
            <span aria-label="nixie is working" className={spinner} role="progressbar" />
            <span
              aria-atomic="true"
              aria-live="polite"
              className={css({ color: 'textMuted', fontSize: 'sm', truncate: true })}
            >
              {activity}
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}
