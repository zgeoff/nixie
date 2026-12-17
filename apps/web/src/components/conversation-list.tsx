import type { ReactNode } from 'react';
import { Fragment } from 'react';
import type { EndedTurn, TurnPreview } from '../conversation/apply-live-event.ts';
import { formatTurnActivity } from '../conversation/format-turn-activity.ts';
import { buildNoticePlacement } from '../notice/build-notice-placement.ts';
import type { OutboxEntry } from '../outbox/use-outbox.ts';
import { css } from '../styled-system/css';
import type { MemoryNotice as MemoryNoticeData, Message } from '../types.ts';
import { MemoryNotice } from './memory-notice.tsx';
import { MessageItem } from './message-item.tsx';
import { OutboxItem } from './outbox-item.tsx';
import { ReplyText } from './reply-text.tsx';
import { TurnSummary } from './turn-summary.tsx';

export interface ConversationListProps {
  readonly messages: readonly Message[];
  readonly notices: readonly MemoryNoticeData[];
  readonly endedTurns: readonly EndedTurn[];
  readonly turn: TurnPreview | null;
  readonly entries: readonly OutboxEntry[];
  readonly isWorking: boolean;
  readonly onRetry: (clientMessageID: string) => void;
  readonly onDiscard: (clientMessageID: string) => void;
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

  const unshown = props.entries.filter(
    (entry) => entry.messageID === undefined || !shown.has(entry.messageID),
  );

  const placed = new Set(props.endedTurns.map((turn) => turn.afterMessageID));

  const activity = formatTurnActivity(props.turn);
  const noticePlacement = buildNoticePlacement(props.messages, props.notices);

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
            <MessageItem message={message} onForgotten={props.onForgotten} />
            {placed.has(message.messageID)
              ? props.endedTurns
                  .filter((turn) => turn.afterMessageID === message.messageID)
                  .map((turn) => <TurnSummary key={turn.turnID} turn={turn} />)
              : null}
            {noticePlacement.has(message.messageID) ? (
              <MemoryNotice notices={noticePlacement.get(message.messageID) ?? []} />
            ) : null}
          </Fragment>
        ))}
        {unshown.map((entry) => (
          <OutboxItem
            entry={entry}
            key={entry.clientMessageID}
            onDiscard={props.onDiscard}
            onRetry={props.onRetry}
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
