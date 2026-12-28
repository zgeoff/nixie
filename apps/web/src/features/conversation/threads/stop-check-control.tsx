import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';

export interface StopCheckControlProps {
  readonly threadID: string;

  // the message that started the check, which names the one to stop
  readonly startMessageID: string;

  // how the check stands
  readonly status: string;
}

// The running check beside the message box, with the button that stops it. The thread stays open.
export function StopCheckControl(props: StopCheckControlProps): ReactNode {
  const queryClient = useQueryClient();
  const stop = usePress('conversation.stop-check', props.startMessageID);

  const sent = useMutation({
    mutationFn: () =>
      runOperation(stop, { threadID: props.threadID, messageID: props.startMessageID }),
    onSettled: () =>
      Promise.all([
        readAgain(queryClient, buildOperationKey('conversation.history')),
        readAgain(queryClient, buildOperationKey('conversation.find')),
      ]),
  });

  return (
    <div className={pageStyles.actions}>
      <span className={pageStyles.muted} role="status">
        Check: {props.status}
      </span>
      <button
        className={pageStyles.button}
        disabled={sent.isPending}
        onClick={() => {
          sent.mutate();
        }}
        type="button"
      >
        Stop check
      </button>
      <PressWait press={stop} />
      {sent.isError ? (
        <p role="alert">
          {readRefusalKind(sent.error) === 'stale'
            ? 'That check had already ended.'
            : describePressError('The check did not stop.', sent.error)}
        </p>
      ) : null}
    </div>
  );
}
