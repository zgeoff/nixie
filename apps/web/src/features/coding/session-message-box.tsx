import { Inline, Pressable, Stack, TextArea } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useCodingRefresh } from './use-coding-refresh.ts';

export interface SessionMessageBoxProps {
  readonly codingID: string;
}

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
      onSubmit={(event) => {
        event.preventDefault();

        if (text.trim() !== '' && !send.isPending) {
          send.mutate();
        }
      }}
    >
      <Stack gap="tight">
        <TextArea
          disabled={send.isPending}
          label="Message to the session"
          onChange={(event) => {
            send.reset();

            setText(event.target.value);
          }}
          placeholder="Write an answer or give the next instruction…"
          rows={3}
          value={text}
        />
        <Inline>
          <Pressable
            disabled={send.isPending || text.trim() === ''}
            kind="sky"
            label={send.isPending ? 'Sending…' : 'Send'}
            size="medium"
            type="submit"
          />
        </Inline>
        <PressWait press={press} />
        {send.isSuccess ? (
          <p role="status">
            {send.data.kind === 'sending'
              ? 'Queued for delivery.'
              : 'Sent. Replies appear in the history.'}
          </p>
        ) : null}
        <PressError error={send.error}>The message was not sent.</PressError>
      </Stack>
    </form>
  );
}
