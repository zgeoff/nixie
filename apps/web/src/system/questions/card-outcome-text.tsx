import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { pageStyles } from '../shell/page-styles.ts';
import { AnsweredFrom } from './answered-from.tsx';
import { formatAnswer } from './format-answer.ts';
import { formatReleased } from './format-released.ts';
import { GoneOutcome } from './gone-outcome.tsx';
import type { CardOutcome } from './pick-question-cards.ts';

export interface CardOutcomeTextProps {
  readonly outcome: CardOutcome;
  readonly questionID: string;
}

// How a card's question ended, in place of its buttons.
export function CardOutcomeText(props: CardOutcomeTextProps): ReactNode {
  return match(props.outcome)
    .with({ kind: 'answered' }, (answered) => (
      <p role="status">
        {formatAnswer(answered.answer, answered.choice)}
        {answered.answer.kind === 'closed' ? <AnsweredFrom state={answered.answer.state} /> : null}
      </p>
    ))
    .with({ kind: 'unknown' }, () => (
      <p role="status">
        nixie did not confirm your answer, and this no longer waits.{' '}
        <Link className={pageStyles.link} to="/activity">
          See Activity for how it ended.
        </Link>
      </p>
    ))
    .with({ kind: 'released' }, (released) => (
      <p role="status">
        {formatReleased(released.choice)}{' '}
        <Link className={pageStyles.link} to="/activity">
          See Activity for how it ended.
        </Link>
      </p>
    ))
    .with({ kind: 'gone' }, () => <GoneOutcome questionID={props.questionID} />)
    .exhaustive();
}
