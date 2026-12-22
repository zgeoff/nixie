import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import type { ForgottenMessage } from './forget-confirmation.tsx';
import { ForgetConfirmation } from './forget-confirmation.tsx';

export interface ForgetControlProps {
  readonly messageID: string;
  readonly onForgotten: (messageID: string, forgotten: ForgottenMessage) => void;
}

const control = css({
  color: 'textMuted',
  display: 'block',
  fontSize: 'sm',
  marginTop: '1',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function ForgetControl(props: ForgetControlProps): ReactNode {
  const isCatchingUp = useCatchingUp('conversation.read');
  const [isOpen, setOpen] = useState(false);

  if (!isOpen) {
    return (
      <button
        className={control}
        disabled={isCatchingUp}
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
    <ForgetConfirmation
      messageID={props.messageID}
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={props.onForgotten}
    />
  );
}
