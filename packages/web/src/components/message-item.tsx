import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { pickCodeRuns } from '../conversation/pick-code-runs.ts';
import { css } from '../styled-system/css';
import type { Message } from '../types.ts';
import { ForgetControl } from './forget-control.tsx';
import { ReplyText } from './reply-text.tsx';
import { RunForgetOffer } from './run-forget-offer.tsx';
import { SentFile } from './sent-file.tsx';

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

  // the code runs the owner just forgot a message from, kept past the forget that drops its words
  const [runs, setRuns] = useState<readonly string[]>([]);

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
            {present.file === undefined ? null : <SentFile file={present.file} />}
            <ForgetControl
              messageID={present.messageID}
              onForgotten={(messageID, sources) => {
                setRuns(pickCodeRuns(sources));

                props.onForgotten(messageID);
              }}
            />
          </>
        ))
        .exhaustive()}
      {runs.map((run) => (
        <RunForgetOffer
          key={run}
          onClosed={() => {
            setRuns(runs.filter((shown) => shown !== run));
          }}
          run={run}
        />
      ))}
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
