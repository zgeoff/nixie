import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runForValue } from '../../system/act/run-for-value.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import type { SourceRef } from '../../system/modules/types.ts';

// What the forget of a message left behind.
export interface ForgottenMessage {
  readonly sources: readonly SourceRef[];
  readonly mayLeaveQuotes: boolean;
}

export interface ForgetConfirmationProps {
  readonly messageID: string;
  readonly onClosed: () => void;
  readonly onForgotten: (messageID: string, forgotten: ForgottenMessage) => void;
}

const confirmation = css({
  alignItems: 'baseline',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  marginTop: '1',
});

// The view drops the words as soon as the API confirms the forget, so the owner sees the result
// even when no live event follows: the stream may be down, or another device forgot it first.
export function ForgetConfirmation(props: ForgetConfirmationProps): ReactNode {
  const press = usePress('conversation.forget', props.messageID);
  const isCatchingUp = useCatchingUp('conversation.read');

  const forget = useMutation({
    mutationFn: (messageID: string) => runForValue(press, { messageID }),
    onSuccess: (forgotten) => {
      props.onClosed();

      const left =
        forgotten.kind === 'forgotten'
          ? { sources: forgotten.sources, mayLeaveQuotes: forgotten.mayLeaveQuotes === true }
          : { sources: [], mayLeaveQuotes: false };

      props.onForgotten(props.messageID, left);
    },
  });

  return (
    <div aria-label="Forget this message" className={confirmation} role="group">
      <span>
        Forget this message for good? nixie erases its text. {REPEATS_KEEP_FORGOTTEN_TEXT}{' '}
        {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <button
        disabled={isCatchingUp || forget.isPending}
        onClick={() => {
          forget.mutate(props.messageID);
        }}
        type="button"
      >
        Forget for good
      </button>
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep
      </button>
      <PressWait state={press.state} />
      {forget.isError ? (
        <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
      ) : null}
    </div>
  );
}
