import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { PressWaitProps } from '../../system/act/press-wait.tsx';
import { ApprovalWait } from './approval-wait.tsx';
import { pickQuestionID } from './pick-question-id.ts';

interface PressFeedbackProps extends PressWaitProps {
  readonly error: unknown;

  // what waits for an approval, such as: Turning on conversation
  readonly waiting: string;

  // what did not happen, such as: The model was not saved.
  readonly children: string;
}

// What a press waits for, and why it did not go through.
export function PressFeedback(props: PressFeedbackProps): ReactNode {
  const questionID = pickQuestionID(props.error);

  return (
    <>
      <PressWait press={props.press} />
      {questionID === null ? (
        <PressError error={props.error}>{props.children}</PressError>
      ) : (
        <ApprovalWait questionID={questionID}>{props.waiting}</ApprovalWait>
      )}
    </>
  );
}
