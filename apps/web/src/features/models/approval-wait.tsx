import type { ReactNode } from 'react';
import { InlineLink } from '../../system/links/inline-link.ts';

interface ApprovalWaitProps {
  readonly questionID: string;

  // what waits, such as: Turning on conversation
  readonly children: string;
}

// Says that a press waits for the user's approval, with a link to it.
export function ApprovalWait(props: ApprovalWaitProps): ReactNode {
  return (
    <p role="status">
      {props.children} waits for{' '}
      <InlineLink params={{ question: props.questionID }} to="/approvals/$question">
        your approval
      </InlineLink>
      .
    </p>
  );
}
