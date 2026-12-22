import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { formatActor } from '../../system/actors/format-actor.ts';
import type { Actors } from '../../system/actors/use-actors.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { ReplyText } from '../../system/text/reply-text.tsx';
import type { ForgottenMessage } from './forget-confirmation.tsx';
import { ForgetControl } from './forget-control.tsx';
import { FreshStartLine } from './fresh-start-line.tsx';
import type { Message } from './types.ts';

export interface MessageItemProps {
  readonly message: Message;
  readonly actors: Actors;
  readonly onForgotten: (messageID: string) => void;
}

const speaker = css({ display: 'block', fontWeight: 'semibold' });
const muted = css({ color: 'textMuted' });
const ownerText = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

export function MessageItem(props: MessageItemProps): ReactNode {
  const message = props.message;
  const modules = useWebModules();
  const isYours = message.author.kind === 'actor' && message.author.actorID === props.actors.youID;
  const fileView = modules.find((module) => module.FileView !== undefined)?.FileView;

  // the records the owner just forgot a message from, and whether a quote may stay, kept past the
  // forget that drops its words
  const [left, setLeft] = useState<ForgottenMessage>({ sources: [], mayLeaveQuotes: false });

  if (message.state === 'fresh-start') {
    return <FreshStartLine atMs={message.atMs} />;
  }

  return (
    <li>
      <strong className={speaker}>{formatSpeaker(message, props.actors)}</strong>{' '}
      {match(message)
        .with({ state: 'forgotten' }, () => <span className={muted}>— forgotten</span>)
        .with({ state: 'damaged' }, () => (
          <span className={muted}>— this message would not open, so its text can't be shown</span>
        ))
        .with({ state: 'present' }, (present) => {
          const FileView = fileView;

          return (
            <>
              {isYours ? (
                <span className={ownerText}>{present.text}</span>
              ) : (
                <ReplyText
                  text={
                    present.author.kind === 'sender'
                      ? formatOutsideText(present.text)
                      : present.text
                  }
                />
              )}
              <ForgetControl
                messageID={present.messageID}
                onForgotten={(messageID, forgotten) => {
                  setLeft(forgotten);

                  props.onForgotten(messageID);
                }}
              />
              {(present.files ?? []).map((file) =>
                FileView === undefined ? (
                  <span className={muted} key={file}>
                    A file · This nixie opens no files
                  </span>
                ) : (
                  <FileView file={file} key={file} />
                ),
              )}
            </>
          );
        })
        .exhaustive()}
      {left.mayLeaveQuotes ? (
        <p className={muted} role="status">
          {DAMAGED_MAY_LEAVE_QUOTES_TEXT}
        </p>
      ) : null}
      {left.sources.length === 0
        ? null
        : modules.map((module) => {
            const SourceOffer = module.SourceOffer;

            return SourceOffer === undefined ? null : (
              <SourceOffer key={module.name} sources={left.sources} />
            );
          })}
    </li>
  );
}

function formatSpeaker(message: Message, actors: Actors): string {
  return match(message.author)
    .with({ kind: 'actor' }, (author) => formatActor(author.actorID, actors.youID, actors.labels))
    .with({ kind: 'sender' }, (author) => `nixie · ${author.sender}`)
    .exhaustive();
}
