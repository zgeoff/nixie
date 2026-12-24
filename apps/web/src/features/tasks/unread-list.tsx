import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import type { WholeTask } from './types.ts';

export interface UnreadListProps {
  readonly messages: WholeTask['unread'];
}

const HEADING = 'Waiting for its next start';
const words = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

// What a task was sent between two starts, which is in no thread yet.
export function UnreadList(props: UnreadListProps): ReactNode {
  return props.messages.length === 0 ? null : (
    <section aria-label={HEADING}>
      <h2 className={pageStyles.subheading}>{HEADING}</h2>
      <ul className={pageStyles.list}>
        {props.messages.map((message) => (
          <li key={message.messageID}>
            <strong>
              <Sender from={message.from} taskID={message.taskID} />
            </strong>{' '}
            <span className={pageStyles.muted}>
              <ShownTime atMs={message.atMs} />
            </span>
            {message.text === null ? (
              <p className={pageStyles.muted}>— forgotten</p>
            ) : (
              <p className={words}>
                {message.from === 'user' ? message.text : formatOutsideText(message.text)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

type UnreadMessage = WholeTask['unread'][number];

interface SenderProps {
  readonly from: UnreadMessage['from'];
  readonly taskID: string | null;
}

function Sender(props: SenderProps): ReactNode {
  if (props.taskID === null) {
    return props.from === 'user' ? 'You' : 'The conversation';
  }

  return (
    <Link className={pageStyles.link} params={{ taskID: props.taskID }} to="/tasks/$taskID">
      Another task
    </Link>
  );
}
