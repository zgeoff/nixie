import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { css } from '../styled-system/css';
import type { Message } from '../types.ts';
import { ForgetControl } from './forget-control.tsx';
import { ReplyText } from './reply-text.tsx';

export interface MessageItemProps {
  readonly message: Message;
  readonly onForgotten: (messageID: string) => void;
}

const speaker = css({ display: 'block', fontWeight: 'semibold' });
const muted = css({ color: 'textMuted' });
const ownerText = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

export function MessageItem(props: MessageItemProps): ReactNode {
  const message = props.message;
  const isYours = message.from === 'owner';

  return (
    <li>
      <strong className={speaker}>{formatSpeaker(message)}</strong>{' '}
      {match(message)
        .with({ state: 'forgotten' }, () => <span className={muted}>— forgotten</span>)
        .with({ state: 'damaged' }, () => (
          <span className={muted}>— this message would not open, so its text can't be shown</span>
        ))
        .with({ state: 'present' }, (present) => (
          <>
            {isYours ? (
              <span className={ownerText}>{present.text}</span>
            ) : (
              <ReplyText text={present.text} />
            )}
            <ForgetControl messageID={present.messageID} onForgotten={props.onForgotten} />
          </>
        ))
        .exhaustive()}
    </li>
  );
}

function formatSpeaker(message: Message): string {
  return match(message.from)
    .with('owner', () => 'You')
    .with('assistant', () => 'nixie')
    .with('sender', () => `nixie · ${message.sender ?? 'a feature'}`)
    .exhaustive();
}
