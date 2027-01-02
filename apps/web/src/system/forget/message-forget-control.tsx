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

  // the forget of the module that owns messages, when left out
  readonly call?: ForgetCall | undefined;

  // what goes and what stays, for a page that holds more than the message
  readonly question?: string;
  readonly otherRecords?: string;

  // the read that showed the message, which keeps the forget off while it may be old
  readonly shownBy: OperationName;
  readonly onForgotten: () => void;
  readonly renderActions: (onForget: () => void, disabled: boolean) => ReactNode;
}

export function MessageForgetControl(props: MessageForgetControlProps): ReactNode {
  const isCatchingUp = useCatchingUp(props.shownBy);
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      {props.renderActions(() => {
        setOpen(true);
      }, isCatchingUp)}
      {isOpen ? (
        <ForgetConfirmation
          call={props.call}
          label={`Forget this ${props.noun}`}
          onClosed={() => {
            setOpen(false);
          }}
          onForgotten={props.onForgotten}
          {...(props.otherRecords === undefined ? {} : { otherRecords: props.otherRecords })}
          question={props.question ?? 'Nixie erases the text.'}
          shownBy={props.shownBy}
          subject={{ type: MESSAGE_SUBJECT_TYPE, id: props.messageID }}
        />
      ) : null}
    </>
  );
}
