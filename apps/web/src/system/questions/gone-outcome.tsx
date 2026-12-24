import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { AnsweredFrom } from './answered-from.tsx';
import { formatClosedState } from './format-closed-state.ts';

export interface GoneOutcomeProps {
  readonly questionID: string;
}

// How a question ended that left the list with no answer from this page, and where you answered it.
export function GoneOutcome(props: GoneOutcomeProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery(
    buildOperationQuery(nixie, 'kernel.questions', { questionID: props.questionID }),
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
      <Link className={pageStyles.link} to="/activity">
        See Activity for how it ended.
      </Link>
    </p>
  );
}
