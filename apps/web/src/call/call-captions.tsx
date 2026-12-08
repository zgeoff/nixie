import type { ReactNode } from 'react';
import { useConversationRecords } from '../conversation/use-conversation-records';
import { css } from '../styled-system/css';
import { collectCaptions } from './collect-captions';

const list = css({ display: 'flex', flexDirection: 'column', gap: '1', marginBlock: '4' });
const speaker = css({ fontWeight: 'bold' });

export interface CallCaptionsProps {
  // the call's own thread
  readonly thread: string;
}

// The captions of the call, read from its thread and followed on the live stream, which picks up
// after a break where it left off. A reconnect of the call keeps the same thread, so the list stays.
export function CallCaptions(props: CallCaptionsProps): ReactNode {
  const conversation = useConversationRecords(props.thread);
  const captions = collectCaptions(conversation.records);

  if (captions.length === 0) {
    return null;
  }

  return (
    <section aria-label="Captions">
      <ol className={list}>
        {captions.map((caption) => (
          <li key={caption.sequence}>
            <span className={speaker}>{caption.speaker === 'you' ? 'You' : 'nixie'}: </span>
            {caption.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
