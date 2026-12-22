import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import {
  BACKUPS_KEEP_FORGOTTEN_TEXT,
  REPEATS_KEEP_FORGOTTEN_TEXT,
} from '../../system/forget/constants.ts';
import type { SourceRef } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface ForgetConfirmationProps {
  readonly messageID: string;
  readonly onClosed: () => void;
  readonly onForgotten: (messageID: string, sources: readonly SourceRef[]) => void;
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
  const nixie = useNixieClient();
  const isCatchingUp = useConversationCatchingUp();

  const forget = useMutation({
    mutationFn: (messageID: string) => runRead(nixie, 'conversation.forget', { messageID }),
    onSuccess: (forgotten) => {
      props.onClosed();

      const sources = forgotten.kind === 'forgotten' ? forgotten.sources : [];

      props.onForgotten(props.messageID, sources);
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
      {forget.isError ? (
        <p role="alert">The forget did not finish. {describeCallError(forget.error)}</p>
      ) : null}
    </div>
  );
}
