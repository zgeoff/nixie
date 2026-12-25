import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { ActivityLink } from '../activity/activity-link.tsx';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { AnsweredFrom } from './answered-from.tsx';
import { formatClosedState } from './format-closed-state.ts';
import type { Question } from './types.ts';

export interface GoneOutcomeProps {
  readonly question: Pick<Question, 'id' | 'actionID'>;
}

// How a question ended that left the list with no answer from this page, and where you answered it.
export function GoneOutcome(props: GoneOutcomeProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'kernel.questions', { questionID: props.question.id }),
  );

  const state = read.data?.[0]?.state;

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
      <ActivityLink actionID={props.question.actionID}>See Activity for how it ended.</ActivityLink>
    </p>
  );
}
