import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { PressWaitProps } from '../../system/act/press-wait.tsx';
import { InlineLink } from '../../system/links/inline-link.ts';

export interface AgentChangeStatusProps {
  readonly change: PressWaitProps & {
    readonly questionID: string | null;
    readonly error: Error | null;
  };

  // what did not happen, such as: The agent was not added.
  readonly children: string;
}

// What a change to an agent waits for, and why it did not go through.
export function AgentChangeStatus(props: AgentChangeStatusProps): ReactNode {
  const change = props.change;

  return (
    <>
      <PressWait press={change.press} />
      {change.questionID === null ? null : (
        <p role="status">
          Open{' '}
          <InlineLink params={{ question: change.questionID }} to="/approvals/$question">
            Approvals
          </InlineLink>{' '}
          to review this request.
        </p>
      )}
      <PressError error={change.error}>{props.children}</PressError>
    </>
  );
}
