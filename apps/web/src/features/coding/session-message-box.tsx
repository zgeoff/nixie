import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface SessionMessageBoxProps {
  readonly codingID: string;
}

const box = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  padding: '2',
  width: 'full',
});

// Sends the session a message beside its input. Its answer comes into the history.
export function SessionMessageBox(props: SessionMessageBoxProps): ReactNode {
  const press = usePress('coding.message', props.codingID);
  const refresh = useCodingRefresh();
  const [text, setText] = useState('');

  const send = useMutation({
    mutationFn: () => runOperation(press, { codingID: props.codingID, text: text.trim() }),
    onSuccess: () => {
      setText('');
    },
    onSettled: refresh,
  });

  return (
    <form
      aria-label="Write to this session"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate();
      }}
    >
      <textarea
        aria-label="Message to the session"
        className={box}
        disabled={send.isPending}
        onChange={(event) => {
          setText(event.target.value);
        }}
        rows={3}
        value={text}
      />
      <button
        className={pageStyles.button}
        disabled={send.isPending || text.trim() === ''}
        type="submit"
      >
        {send.isPending ? 'Sending…' : 'Send'}
      </button>
      <PressWait press={press} />
      {send.isSuccess ? (
        <p role="status">
          {send.data.kind === 'sending'
            ? 'It has not gone out yet. nixie sends it as soon as it can.'
            : 'Sent. The answer comes into the history.'}
        </p>
      ) : null}
      {send.isError ? (
        <p role="alert">{describePressError('The message was not sent.', send.error)}</p>
      ) : null}
    </form>
  );
}
