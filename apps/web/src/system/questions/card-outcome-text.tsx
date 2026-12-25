import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { ActivityLink } from '../activity/activity-link.tsx';
import { AnsweredFrom } from './answered-from.tsx';
import { formatAnswer } from './format-answer.ts';
import { formatReleased } from './format-released.ts';
import { GoneOutcome } from './gone-outcome.tsx';
import type { CardOutcome } from './pick-question-cards.ts';
import type { Question } from './types.ts';

export interface CardOutcomeTextProps {
  readonly outcome: CardOutcome;
  readonly question: Pick<Question, 'id' | 'actionID'>;
}

// How a card's question ended, in place of its buttons.
export function CardOutcomeText(props: CardOutcomeTextProps): ReactNode {
  const actionID = props.question.actionID;

  return match(props.outcome)
    .with({ kind: 'answered' }, (answered) => (
      <p role="status">
        {formatAnswer(answered.answer, answered.choice)}
        {answered.answer.kind === 'closed' ? <AnsweredFrom state={answered.answer.state} /> : null}
        {answered.answer.kind === 'answered' || answered.answer.kind === 'closed' ? (
          <>
            {' '}
            <ActivityLink actionID={actionID}>See it in Activity.</ActivityLink>
          </>
        ) : null}
      </p>
    ))
    .with({ kind: 'unknown' }, () => (
      <p role="status">
        nixie did not confirm your answer, and this no longer waits.{' '}
        <ActivityLink actionID={actionID}>See Activity for how it ended.</ActivityLink>
      </p>
    ))
    .with({ kind: 'released' }, (released) => (
      <p role="status">
        {formatReleased(released.choice)}{' '}
        <ActivityLink actionID={actionID}>See Activity for how it ended.</ActivityLink>
      </p>
    ))
    .with({ kind: 'gone' }, () => <GoneOutcome question={props.question} />)
    .exhaustive();
}
