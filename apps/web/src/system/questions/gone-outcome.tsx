import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';
import { AnsweredFrom } from './answered-from.tsx';
import { formatAnswer } from './format-answer.ts';
import { formatClosedState } from './format-closed-state.ts';
import { useClosedSend } from './use-closed-send.ts';

export interface GoneOutcomeProps {
  readonly actionID: string;
  readonly questionID: string;
}

// How a question ended that left the list with no answer from this page, where you answered it, and how
// the send that the answer approved ends.
export function GoneOutcome(props: GoneOutcomeProps): ReactNode {
  const closed = useClosedSend({ actionID: props.actionID, questionID: props.questionID });
  const state = closed.state;
  const followed = closed.followed;

  if (state?.kind === 'answered' && followed !== null) {
    return (
      <p role="status">
        {formatAnswer({ kind: 'closed', state, result: followed }, state.choice)}
        <AnsweredFrom state={state} />
      </p>
    );
  }

  return (
    <p role="status">
      {state === undefined || state.kind === 'open' ? (
        'This no longer waits for you.'
      ) : (
        <>
          {formatClosedState(state)}
          <AnsweredFrom state={state} />
        </>
      )}{' '}
      <Link className={pageStyles.link} to="/activity">
        See Activity for how it ended.
      </Link>
    </p>
  );
}
