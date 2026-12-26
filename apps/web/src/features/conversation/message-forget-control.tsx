import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';

export interface MessageForgetControlProps {
  readonly messageID: string;

  // what the question calls it
  readonly noun: 'message' | 'reply';
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const control = css({
  color: 'textMuted',
  display: 'block',
  fontSize: 'sm',
  marginTop: '1',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function MessageForgetControl(props: MessageForgetControlProps): ReactNode {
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
      label={`Forget this ${props.noun}`}
      needsEveryAnswer
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={props.onForgotten}
      question={`Forget this ${props.noun} for good? nixie erases its text.`}
      shownBy="conversation.read"
      subject={{ type: MESSAGE_SUBJECT_TYPE, id: props.messageID }}
    />
  );
}
