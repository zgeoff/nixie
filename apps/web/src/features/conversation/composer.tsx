import type { KeyboardEvent, ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface ComposerProps {
  readonly text: string;
  readonly onTextChange: (text: string) => void;
  readonly onSend: (text: string) => void;

  // set while a turn runs, which the owner may stop
  readonly onStop?: (() => void) | undefined;
}

const composer = css({ display: 'flex', flexDirection: 'column', gap: '2' });
const inputRow = css({ alignItems: 'flex-end', display: 'flex', gap: '2' });

const messageBox = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  flex: '1',
  minWidth: '0',
  padding: '2',
  resize: 'vertical',
});

const button = css({
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '2',
  paddingInline: '4',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function Composer(props: ComposerProps): ReactNode {
  const text = props.text;
  const isCatchingUp = useConversationCatchingUp();

  return (
    <form
      className={composer}
      onSubmit={(event) => {
        event.preventDefault();

        const trimmed = text.trim();

        if (trimmed === '') {
          return;
        }

        props.onSend(trimmed);
        props.onTextChange('');
      }}
    >
      <div className={inputRow}>
        <textarea
          aria-label="Message"
          className={messageBox}
          onChange={(event) => {
            props.onTextChange(event.target.value);
          }}
          onKeyDown={handleKeyDown}
          rows={3}
          value={text}
        />
        {props.onStop === undefined ? null : (
          <button className={button} disabled={isCatchingUp} onClick={props.onStop} type="button">
            Stop
          </button>
        )}
        <button className={button} type="submit">
          Send
        </button>
      </div>
    </form>
  );
}

function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }
}
