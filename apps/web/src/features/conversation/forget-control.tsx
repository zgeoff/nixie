import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import type { SourceRef } from '../../system/modules/types.ts';
import { ForgetConfirmation } from './forget-confirmation.tsx';
import { useConversationCatchingUp } from './use-conversation-catching-up.ts';

export interface ForgetControlProps {
  readonly messageID: string;
  readonly onForgotten: (messageID: string, sources: readonly SourceRef[]) => void;
}

const control = css({
  color: 'textMuted',
  display: 'block',
  fontSize: 'sm',
  marginTop: '1',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function ForgetControl(props: ForgetControlProps): ReactNode {
  const isCatchingUp = useConversationCatchingUp();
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
