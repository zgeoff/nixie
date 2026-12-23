import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  DAMAGED_MAY_LEAVE_QUOTES_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';

export interface RunForgetOfferProps {
  readonly run: string;
  readonly onClosed: () => void;
}

const offer = css({
  alignItems: 'baseline',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  marginTop: '1',
});

// After the owner forgets a message a code run sent, the offer to forget the run as well: its
// output, its files and every other message that sent one.
export function RunForgetOffer(props: RunForgetOfferProps): ReactNode {
  const press = usePress('code.forget', props.run);
  const isCatchingUp = useCatchingUp('conversation.read');

  const forget = useMutation({
    mutationFn: () => runOperation(press, { run: props.run }),
  });

  if (forget.isSuccess) {
    return (
      <p className={offer} role="status">
        The code run is forgotten, with its output and files.
        {forget.data.kind === 'ran' && forget.data.value.mayLeaveQuotes === true
          ? ` ${DAMAGED_MAY_LEAVE_QUOTES_TEXT}`
          : null}
      </p>
    );
  }

  return (
    <div aria-label="Forget the code run" className={offer} role="group">
      <span>
        A code run sent this message. Forget the run as well? Its output, its files and every
        message that sent one go for good. {REPEATS_KEEP_FORGOTTEN_TEXT}{' '}
        {BACKUPS_KEEP_FORGOTTEN_TEXT}
      </span>
      <button
        disabled={isCatchingUp || forget.isPending}
        onClick={() => {
          forget.mutate();
        }}
        type="button"
      >
        Forget the code run
      </button>
      <button disabled={forget.isPending} onClick={props.onClosed} type="button">
        Keep the run
      </button>
      <PressWait state={press.state} />
      {forget.isError ? (
        <p role="alert">{describePressError('The forget did not finish.', forget.error)}</p>
      ) : null}
    </div>
  );
}
