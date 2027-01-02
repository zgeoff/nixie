import { Inline, MessageBubble, Reply } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { formatActor } from '../../system/actors/format-actor.ts';
import type { Actors } from '../../system/actors/use-actors.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { MessageForgetControl } from '../../system/forget/message-forget-control.tsx';
import { InlineLink } from '../../system/links/inline-link.ts';
import { MessageActions } from '../../system/messages/message-actions.tsx';
import type { WebModule } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import { FreshStartLine } from './fresh-start-line.tsx';
import { InspectReplyButton } from './inspector/inspect-reply-button.tsx';
import { isModelMessage } from './is-model-message.ts';
import { MessageSource } from './message-source.tsx';
import { SCHEDULED_THREADS_MODULE, SCHEDULED_THREADS_PATH } from './schedule/constants.ts';
import { toMessageAnchor } from './to-message-anchor.ts';
import type { Message } from './types.ts';

export interface MessageItemProps {
  readonly message: Message;
  readonly actors: Actors;
  readonly onForgotten: (messageID: string) => void;
}

export const speaker = css({
  color: 'text.muted',
  display: 'block',
  fontFamily: 'name',
  fontSize: 'sm',
  fontWeight: 'semibold',
  marginBottom: '1',
});

export const replyStyles = css({
  textStyle: 'reply',
  _phone: { textStyle: 'replyPhone' },
  minWidth: '0',
  overflowWrap: 'anywhere',
  position: 'relative',
});

const yours = css({
  alignSelf: 'flex-end',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-end',
  position: 'relative',
  marginInlineStart: 'auto',
  maxWidth: '90%',
  minWidth: '0',
  overflowWrap: 'anywhere',
});

const muted = css({ color: 'text.muted' });
const plainText = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

export function MessageItem(props: MessageItemProps): ReactNode {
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
  const [isOriginal, setOriginal] = useState(false);
  const about = message.about;

  const aboutLink =
    about === undefined
      ? undefined
      : modules
          .find((module) => module.subjects?.types.includes(about.type) === true)
          ?.linkSubject?.(about.id);

  if (message.state === 'fresh-start') {
    return <FreshStartLine atMs={message.atMs} messageID={message.messageID} />;
  }

  const actions =
    message.state === 'present' ? (
      <MessageForgetControl
        call={{ operation: 'conversation.forget', input: { messageID: message.messageID } }}
        shownBy="conversation.read-thread"
        renderActions={(onForget, disabled) => (
          <MessageActions
            disabled={disabled}
            onForget={onForget}
            atMs={message.atMs}
            original={
              isYours && message.text !== ''
                ? { isShown: isOriginal, onChange: setOriginal }
                : undefined
            }
          />
        )}
        messageID={message.messageID}
        noun={isModelMessage(message) ? 'reply' : 'message'}
        onForgotten={() => {
          setForgotten(true);

          props.onForgotten(message.messageID);
        }}
      />
    ) : null;

  return (
    <li className={isYours ? yours : replyStyles} id={toMessageAnchor(message.messageID)}>
      <strong className={isYours ? css({ srOnly: true }) : speaker}>
        {formatSpeaker(message, props.actors)}
      </strong>{' '}
      {sourceThreadID === undefined ? null : (
        <MessageSource atMs={message.atMs} threadID={sourceThreadID} />
      )}
      {message.scheduleID === undefined || !canOpenSchedule ? null : (
        <>
          {' '}
          <InlineLink search={{ schedule: message.scheduleID }} to={SCHEDULED_THREADS_PATH}>
            Schedule
          </InlineLink>
        </>
      )}
      {aboutLink === undefined ? null : (
        <>
          <InlineLink to={aboutLink.to}>{aboutLink.label}</InlineLink>{' '}
        </>
      )}
      {message.replyTo === undefined || message.state !== 'present' ? null : (
        <>
          <InlineLink
            hash={toMessageAnchor(message.replyTo)}
            search={{ message: message.replyTo }}
            to="."
          >
            In reply
          </InlineLink>{' '}
        </>
      )}
      {match(message)
        .with({ state: 'forgotten' }, () => <span className={muted}>— forgotten</span>)
        .with({ state: 'present' }, (present) => {
          const FileView = fileView;

          // the words of a file that nixie sent are its caption, which goes under it
          const isCaption = !isYours && (present.files ?? []).length > 0;
          const isModels = isModelMessage(present);

          const text = isYours
            ? present.text
            : formatOutsideText(describeMessage(present, modules) ?? present.text);

          // Outside messages stay literal so a code keeps its stars and a link shows its address.
          const words =
            isYours && text !== '' ? (
              <MessageBubble>
                {isOriginal ? text : <ReplyText text={text} preserveLines />}
              </MessageBubble>
            ) : (
              <span className={plainText}>{text}</span>
            );

          const footer = isYours ? null : (
            <Inline gap="loose">
              {isModels ? <InspectReplyButton messageID={present.messageID} /> : null}
              {actions}
            </Inline>
          );

          const inReply = isModels && !isCaption;

          return (
            <>
              {inReply ? (
                <Reply summary={footer}>
                  <ReplyText text={text} />
                </Reply>
              ) : null}
              {!inReply && !isCaption ? words : null}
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
              {isYours ? actions : null}
              {inReply ? null : footer}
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

// The words that the feature which sent a message has for you, or null when it has none.
function describeMessage(
  message: Extract<Message, { state: 'present' }>,
  modules: readonly WebModule<string>[],
): string | null {
  const author = message.author;

  if (author.kind !== 'sender') {
    return null;
  }

  return (
    modules.find((module) => module.name === author.sender)?.describeMessage?.(message.text) ?? null
  );
}
