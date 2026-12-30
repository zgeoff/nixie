import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { formatActor } from '../../system/actors/format-actor.ts';
import type { Actors } from '../../system/actors/use-actors.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { FreshStartLine } from './fresh-start-line.tsx';
import { InspectReplyButton } from './inspector/inspect-reply-button.tsx';
import { isModelMessage } from './is-model-message.ts';
import { MessageForgetControl } from './message-forget-control.tsx';
import { MessageSource } from './message-source.tsx';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from './schedule/constants.ts';
import { ThreadMessageItem } from './thread-message-item.tsx';
import { toMessageAnchor } from './to-message-anchor.ts';
import type { Message } from './types.ts';

export interface MessageItemProps {
  readonly message: Message;
  readonly actors: Actors;
  readonly onForgotten: (messageID: string) => void;
  readonly isOrdinary?: boolean | undefined;
}

export function MessageItem(props: MessageItemProps): ReactNode {
  const message = props.message;
  const threadID = message.author.kind === 'sender' ? message.author.threadID : undefined;
  const isAbout = message.author.kind === 'sender' && message.author.isAbout === true;

  return threadID === undefined ||
    isAbout ||
    props.isOrdinary === true ||
    message.scheduleID !== undefined ? (
    <WholeMessageItem {...props} />
  ) : (
    <ThreadMessageItem atMs={message.atMs} messageID={message.messageID} threadID={threadID}>
      <WholeMessageItem {...props} />
    </ThreadMessageItem>
  );
}

const speaker = css({ display: 'block', fontWeight: 'semibold' });
const muted = css({ color: 'textMuted' });
const plainText = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

function WholeMessageItem(props: MessageItemProps): ReactNode {
  const message = props.message;
  const modules = useWebModules();
  const isYours = message.author.kind === 'actor' && message.author.actorID === props.actors.youID;
  const fileView = modules.find((module) => module.FileView !== undefined)?.FileView;
  const canOpenSchedule = modules.some((module) => module.name === SCHEDULED_THREADS_MODULE);

  const sourceThreadID =
    message.originThreadID ??
    (message.author.kind === 'sender' ? message.author.threadID : undefined);

  // set by a forget on this page, and kept past it, when the message has lost its words
  const [forgotten, setForgotten] = useState<true | null>(null);

  if (message.state === 'fresh-start') {
    return <FreshStartLine atMs={message.atMs} messageID={message.messageID} />;
  }

  return (
    <li id={toMessageAnchor(message.messageID)}>
      <strong className={speaker}>{formatSpeaker(message, props.actors)}</strong>{' '}
      {sourceThreadID === undefined ? null : (
        <MessageSource atMs={message.atMs} threadID={sourceThreadID} />
      )}
      {message.scheduleID === undefined || !canOpenSchedule ? null : (
        <>
          {' '}
          <Link
            className={pageStyles.link}
            search={{ schedule: message.scheduleID }}
            to={SCHEDULED_THREADS_PATH}
          >
            Schedule
          </Link>
        </>
      )}
      {message.replyTo === undefined || message.state !== 'present' ? null : (
        <>
          <Link
            className={muted}
            hash={toMessageAnchor(message.replyTo)}
            search={{ message: message.replyTo }}
            to="."
          >
            In reply
          </Link>{' '}
        </>
      )}
      {match(message)
        .with({ state: 'forgotten' }, () => <span className={muted}>— forgotten</span>)
        .with({ state: 'damaged' }, () => (
          <span className={muted}>— this message would not open, so its text can't be shown</span>
        ))
        .with({ state: 'present' }, (present) => {
          const FileView = fileView;

          // the words of a file that nixie sent are its caption, which goes under it
          const isCaption = !isYours && (present.files ?? []).length > 0;
          const isModels = isModelMessage(present);
          const text = isYours ? present.text : formatOutsideText(present.text);

          // Words that the model didn't write show as they came, so a code keeps its stars and a link
          // shows its address.
          const words =
            isModels && !isCaption ? (
              <ReplyText text={text} />
            ) : (
              <span className={plainText}>{text}</span>
            );

          return (
            <>
              {isCaption ? null : words}
              {isModels ? <InspectReplyButton messageID={present.messageID} /> : null}
              <MessageForgetControl
                isOrdinary={props.isOrdinary}
                messageID={present.messageID}
                noun={isModels ? 'reply' : 'message'}
                onForgotten={() => {
                  setForgotten(true);

                  props.onForgotten(present.messageID);
                }}
              />
              {(present.files ?? []).length === 0 ? null : (
                <div
                  className={css({
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '1',
                    '& > *': { minWidth: '0', overflowWrap: 'anywhere' },
                    '& > :has(button > img), & > :has(> span:only-child)': {
                      width: '16',
                      overflowWrap: 'anywhere',
                    },
                    '& button > img': { width: '16', height: '16', objectFit: 'cover' },
                  })}
                >
                  {(present.files ?? []).map((file) =>
                    FileView === undefined ? (
                      <span className={muted} key={file}>
                        A file · This nixie opens no files
                      </span>
                    ) : (
                      <FileView file={file} key={file} />
                    ),
                  )}
                </div>
              )}
              {isCaption ? words : null}
            </>
          );
        })
        .exhaustive()}
      {forgotten === null ? null : <AfterForgetLines />}
    </li>
  );
}

function formatSpeaker(message: Message, actors: Actors): string {
  if (message.agentLabel !== undefined) {
    return message.agentLabel;
  }

  return match(message.author)
    .with({ kind: 'actor' }, (author) => formatActor(author.actorID, actors.youID, actors.labels))
    .with({ kind: 'sender' }, (author) => `nixie · ${author.sender}`)
    .exhaustive();
}
