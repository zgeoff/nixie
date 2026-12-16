import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface ForgetControlProps {
  readonly messageID: string;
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

// The stream reports the forget, which turns the message into its forgotten place.
export function ForgetControl(props: ForgetControlProps): ReactNode {
  const nixie = useNixieClient();
  const [isOpen, setOpen] = useState(false);
  const forget = useMutation(nixie.queryUtils.conversation.forget.mutationOptions());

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
          forget.mutate({ messageID: props.messageID });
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
