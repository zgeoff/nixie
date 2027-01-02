import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useCatchingUp } from '../live/use-catching-up.ts';
import type { ForgetCall } from '../modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../subjects/constants.ts';
import type { OperationName } from '../types.ts';
import { ForgetConfirmation } from './forget-confirmation.tsx';

export interface MessageForgetControlProps {
  readonly messageID: string;

  // what the question calls it
  readonly noun: 'message' | 'reply' | 'line';
  readonly call: ForgetCall;

  // the read that showed the message, which keeps the forget off while it may be old
  readonly shownBy: OperationName;
  readonly onForgotten: () => void;
  readonly renderActions?: (onForget: () => void, disabled: boolean) => ReactNode;
}

const control = css({
  color: 'textMuted',
  cursor: 'pointer',
  display: 'inline-block',
  textStyle: 'replySummary',
  minHeight: { base: '24px', _touch: '44px' },
  marginInlineStart: '2',
  _hover: { textDecoration: 'underline' },
  '@media (hover: hover) and (pointer: fine)': {
    'li:not(:hover, :focus-within) &': { opacity: '0' },
  },
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export function MessageForgetControl(props: MessageForgetControlProps): ReactNode {
  const isCatchingUp = useCatchingUp(props.shownBy);
  const [isOpen, setOpen] = useState(false);

  const ask = () => {
    setOpen(true);
  };

  return (
    <>
      {props.renderActions === undefined ? (
        <button className={control} disabled={isCatchingUp} onClick={ask} type="button">
          Forget
        </button>
      ) : (
        props.renderActions(ask, isCatchingUp)
      )}
      {isOpen ? (
        <ForgetConfirmation
          call={props.call}
          label={`Forget this ${props.noun}`}
          onClosed={() => {
            setOpen(false);
          }}
          onForgotten={props.onForgotten}
          question="Nixie erases the text."
          shownBy={props.shownBy}
          subject={{ type: MESSAGE_SUBJECT_TYPE, id: props.messageID }}
        />
      ) : null}
    </>
  );
}
