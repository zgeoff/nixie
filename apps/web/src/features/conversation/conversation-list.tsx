import type { ReactNode } from 'react';
import { Fragment, use } from 'react';
import { css, cx } from '../../styled-system/css';
import type { Actors } from '../../system/actors/use-actors.ts';
import { Reply } from '../../system/design/reply/reply.tsx';
import { ReplyText } from '../../system/text/reply-text.tsx';
import type { InboxID } from '../../system/types.ts';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { UnsentItem } from '../../system/unsent/unsent-item.tsx';
import { InspectionContext } from './inspector/inspection-context.ts';
import { MessageItem, replyStyles, speaker } from './message-item.tsx';
import { TurnLine } from './turns/turn-line.tsx';
import type { TurnEntry } from './turns/types.ts';
import type { Message } from './types.ts';

export interface ConversationListProps {
  readonly messages: readonly Message[];
  readonly hasCompleteHistory: boolean;
  readonly linkedMessageID: string | undefined;
  readonly showsRecords: boolean;
  readonly threadID?: InboxID | undefined;
  readonly agentLabel?: string | undefined;

  // the files the assistant sent, by the reply they stand under
  readonly filesAfter: ReadonlyMap<string, readonly Message[]>;

  // what nixie changed during the turn that ends at the message
  readonly renderNotesAfter: (messageID: string, folded?: ReadonlySet<string>) => ReactNode;
  readonly actors: Actors;

  // the lines of the turns, by the message they stand after, or null for those before them all
  readonly lines: ReadonlyMap<string | null, readonly TurnEntry[]>;
  readonly previews: readonly {
    readonly text: string;
    readonly messageID: string;
    readonly key?: string;
    readonly agentLabel?: string;
  }[];
  readonly entries: readonly UnsentEntry[];
  readonly isWorking: boolean;

  // what the assistant is doing now in a long turn, or null for the spinner alone
  readonly line: string | null;
  readonly participantActivity?: ReactNode;
  readonly onSend: (clientActionID: string) => void;
  readonly onDiscard: (clientActionID: string) => void;
  readonly onForgotten: (messageID: string) => void;
}

const column = {
  marginInline: 'auto',
  maxWidth: '696px',
  paddingInline: '4',
  width: 'full',
} as const;

const list = {
  display: 'flex',
  flexDirection: 'column',
  gap: '24px',
  _phone: { gap: '20px' },
  justifyContent: 'flex-end',
  '&:not(:empty)': { minHeight: 'calc(100% - 24px)' },
  paddingBlock: '5',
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
const previewFooter = css({ height: { base: '8', _touch: '11' } });

export function ConversationList(props: ConversationListProps): ReactNode {
  const inspection = use(InspectionContext);

  const streaming = new Set(props.previews.map((draft) => draft.messageID));

  // Hide only the note itself. Its tool calls and the changes that followed it keep their place.
  const isVisible = (message: Message): boolean =>
    message.visibility !== 'transcript' ||
    props.showsRecords ||
    message.messageID === props.linkedMessageID;

  const isEmpty =
    props.hasCompleteHistory &&
    props.entries.length === 0 &&
    props.previews.length === 0 &&
    !props.messages.some(isVisible);

  const renderLines = (messageID: string | null): ReactNode =>
    (props.lines.get(messageID) ?? []).map((entry) =>
      entry.kind === 'tools' &&
      (inspection?.foldedTurns.has(entry.turnID) === true ||
        (inspection?.isOn === false &&
          !props.showsRecords &&
          entry.totals !== null &&
          entry.totals.replyID !== null &&
          streaming.has(entry.totals.replyID))) ? null : (
        <TurnLine
          agentLabel={props.agentLabel}
          entry={entry}
          key={entry.key}
          messages={props.messages}
          threadID={entry.inboxID ?? props.threadID}
          youID={props.actors.youID}
        />
      ),
    );

  return (
    <>
      {isEmpty ? (
        <p className={css(column, { color: 'textMuted', fontSize: 'sm', paddingBlock: '2' })}>
          No messages yet. Write to nixie below.
        </p>
      ) : null}
      <ol aria-label="Conversation" className={css(column, list)}>
        {renderLines(null)}
        {props.messages.map((message) => (
          <Fragment key={message.messageID}>
            {isVisible(message) ? (
              <MessageItem
                actors={props.actors}
                message={message}
                onForgotten={props.onForgotten}
              />
            ) : null}
            {(props.filesAfter.get(message.messageID) ?? []).map((sentFile) => (
              <MessageItem
                actors={props.actors}
                key={sentFile.messageID}
                message={sentFile}
                onForgotten={props.onForgotten}
              />
            ))}
            {renderLines(message.messageID)}
            {props.renderNotesAfter(message.messageID, inspection?.foldedActions)}
          </Fragment>
        ))}
        {props.entries.map((entry) => (
          <UnsentItem
            entry={entry}
            key={entry.message.clientActionID}
            onDiscard={props.onDiscard}
            onSend={props.onSend}
          />
        ))}
        {props.previews.map((reply) => {
          const label = reply.agentLabel ?? props.agentLabel ?? 'nixie';

          return (
            <li
              key={reply.key ?? reply.messageID}
              aria-label={`${label} is writing`}
              className={cx(replyStyles, preview)}
            >
              <strong className={speaker}>{label}</strong>
              <Reply summary={<span aria-hidden="true" className={previewFooter} />}>
                <ReplyText text={reply.text} />
              </Reply>
            </li>
          );
        })}
      </ol>
      {props.participantActivity}
      <div
        className={css(column, { alignItems: 'center', display: 'flex', gap: '2', height: '6' })}
      >
        {props.isWorking ? (
          <>
            <span
              aria-label={`${props.agentLabel ?? 'nixie'} is working`}
              className={spinner}
              role="progressbar"
            />
            <span
              aria-atomic="true"
              aria-live="polite"
              className={css({ color: 'textMuted', fontSize: 'sm', truncate: true })}
            >
              {props.line}
            </span>
          </>
        ) : null}
      </div>
    </>
  );
}
