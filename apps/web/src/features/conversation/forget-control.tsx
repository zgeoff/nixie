import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import type { SourceRef } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export interface ForgetControlProps {
  readonly messageID: string;
  readonly onForgotten: (messageID: string, sources: readonly SourceRef[]) => void;
}

const control = css({ color: 'textMuted', display: 'block', fontSize: 'sm', marginTop: '1' });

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
export function ForgetControl(props: ForgetControlProps): ReactNode {
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);

  const forget = useMutation({
    mutationFn: (messageID: string) => runRead(nixie, 'conversation.forget', { messageID }),
    onSuccess: (forgotten) => {
      setOpen(false);

      const sources = forgotten.kind === 'forgotten' ? forgotten.sources : [];

      props.onForgotten(props.messageID, sources);
    },
  });

  if (!isOpen) {
    return (
      <button
        className={control}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        Forget
      </button>
    );
  }

  return (
    <div aria-label="Forget this message" className={confirmation} role="group">
      <span>Forget this message for good? Its text goes from everywhere nixie keeps it.</span>
      <button
        disabled={forget.isPending}
        onClick={() => {
          forget.mutate(props.messageID);
        }}
        type="button"
      >
        Forget for good
      </button>
      <button
        disabled={forget.isPending}
        onClick={() => {
          setOpen(false);

          forget.reset();
        }}
        type="button"
      >
        Keep
      </button>
      {forget.isError ? (
        <p role="alert">The forget did not finish. {describeCallError(forget.error)}</p>
      ) : null}
    </div>
  );
}
