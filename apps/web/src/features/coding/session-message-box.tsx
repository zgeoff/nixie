import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface SessionMessageBoxProps {
  readonly codingID: string;
}

const box = css({
  textStyle: 'field',
  borderRadius: 'panel',
  backgroundColor: 'bg.raised',
  borderColor: 'borderStrong',
  borderWidth: '1.5px',
  _focusVisible: { outline: '3px solid {colors.border.focus}', outlineOffset: '2px' },
  padding: '3',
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

        if (text.trim() !== '' && !send.isPending) {
          send.mutate();
        }
      }}
    >
      <label className={css({ display: 'grid', gap: '2', textStyle: 'menuGroup' })}>
        Message to the session
        <textarea
          aria-label="Message to the session"
          placeholder="Write an answer or give the next instruction…"
          className={box}
          disabled={send.isPending}
          onChange={(event) => {
            send.reset();

            setText(event.target.value);
          }}
          rows={3}
          value={text}
        />
      </label>
      <div className={css({ display: 'flex', justifyContent: 'flex-end' })}>
        <Pressable
          kind="sky"
          size="medium"
          label={send.isPending ? 'Sending…' : 'Send'}
          disabled={send.isPending || text.trim() === ''}
          type="submit"
        />
      </div>
      <PressWait press={press} />
      {send.isSuccess ? (
        <p role="status">
          {send.data.kind === 'sending'
            ? 'Queued for delivery.'
            : 'Sent. Replies appear in the history.'}
        </p>
      ) : null}
      {send.isError ? (
        <p role="alert">{describePressError('The message was not sent.', send.error)}</p>
      ) : null}
    </form>
  );
}
