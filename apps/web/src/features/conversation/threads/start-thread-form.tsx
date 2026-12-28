import { useMutation } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../../styled-system/css';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

const box = css({
  backgroundColor: 'surface',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  padding: '2',
  width: 'full',
});

const FORM_ID = 'new-thread';

// Opens a thread with its first message, and goes to it.
export function StartThreadForm(): ReactNode {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const create = usePress('conversation.create', FORM_ID);

  const sent = useMutation({
    mutationFn: (message: string) =>
      runOperation(create, {
        message,
        zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    onSuccess: async (ended) => {
      if (ended.kind === 'ran') {
        await navigate({ to: '/threads/$threadID', params: { threadID: ended.value.threadID } });
      }
    },
  });

  return (
    <form
      aria-label="Start a thread"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        const message = text.trim();

        if (message !== '' && !sent.isPending) {
          sent.mutate(message);
        }
      }}
    >
      <textarea
        aria-label="First message"
        className={box}
        onChange={(event) => {
          setText(event.target.value);
        }}
        rows={3}
        value={text}
      />
      <button className={pageStyles.button} disabled={sent.isPending} type="submit">
        Start thread
      </button>
      <PressWait press={create} />
      {sent.isError ? (
        <p role="alert">{describePressError('The thread did not start.', sent.error)}</p>
      ) : null}
    </form>
  );
}
