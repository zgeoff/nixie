import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { match } from 'ts-pattern';
import { pageStyles } from '../shell/page-styles.ts';
import { pickField } from '../utils/pick-field.ts';
import { AnsweredFrom } from './answered-from.tsx';
import { formatAnswer } from './format-answer.ts';
import { formatReleased } from './format-released.ts';
import { GoneOutcome } from './gone-outcome.tsx';
import { hasSend } from './has-send.ts';
import type { CardOutcome } from './pick-question-cards.ts';
import { useClosedSend } from './use-closed-send.ts';
import { useFollowedSend } from './use-followed-send.ts';

export interface CardOutcomeTextProps {
  readonly outcome: CardOutcome;
  readonly actionID: string;
  readonly questionID: string;

  // Whether the action was forgotten. The question keeps its own description.
  readonly isForgotten: boolean;
  readonly showsSignInCode?: boolean;
}

// How a card's question ended, in place of its buttons, and then how the send it approved ends.
export function CardOutcomeText(props: CardOutcomeTextProps): ReactNode {
  return match(props.outcome)
    .with({ kind: 'answered' }, (outcome) => (
      <AnsweredOutcome
        actionID={props.actionID}
        isForgotten={props.isForgotten}
        outcome={outcome}
        showsSignInCode={props.showsSignInCode === true}
      />
    ))
    .with({ kind: 'unknown' }, () => (
      <UnconfirmedOutcome
        actionID={props.actionID}
        questionID={props.questionID}
        isForgotten={props.isForgotten}
      />
    ))
    .with({ kind: 'released' }, (released) => (
      <ReleasedOutcome
        actionID={props.actionID}
        choice={released.choice}
        isForgotten={props.isForgotten}
      />
    ))
    .with({ kind: 'gone' }, () => (
      <GoneOutcome
        actionID={props.actionID}
        questionID={props.questionID}
        isForgotten={props.isForgotten}
      />
    ))
    .exhaustive();
}

interface AnsweredOutcomeProps {
  readonly outcome: Extract<CardOutcome, { kind: 'answered' }>;
  readonly actionID: string;
  readonly isForgotten: boolean;
  readonly showsSignInCode: boolean;
}

function AnsweredOutcome(props: AnsweredOutcomeProps): ReactNode {
  const answer = props.outcome.answer;
  const choice = props.outcome.choice;
  const first = answer.kind === 'answered' || answer.kind === 'closed' ? answer.result : null;

  const isApproved =
    answer.kind === 'closed'
      ? answer.state.kind === 'answered' && answer.state.choice === 'approve'
      : answer.kind === 'answered' && choice === 'approve';

  const followed = useFollowedSend({
    actionID: props.actionID,
    first,
    isForgotten: props.isForgotten,
    isFollowing: isApproved && (first === null || hasSend(first)),
  });

  const shown =
    followed !== null && (answer.kind === 'answered' || answer.kind === 'closed')
      ? { ...answer, result: followed }
      : answer;

  const code =
    props.showsSignInCode &&
    choice === 'approve' &&
    answer.kind === 'answered' &&
    first?.kind === 'done'
      ? pickField(first.value, 'code')
      : undefined;

  return (
    <p role="status">
      {formatAnswer(shown, choice)}
      {typeof code === 'string' && /^[A-Z0-9]{5}-[A-Z0-9]{5}$/u.test(code) ? (
        <>
          {' '}
          Sign-in code <code>{code}</code>
        </>
      ) : null}
      {answer.kind === 'closed' ? <AnsweredFrom state={answer.state} /> : null}
    </p>
  );
}

interface UnconfirmedOutcomeProps {
  readonly isForgotten: boolean;
  readonly actionID: string;
  readonly questionID: string;
}

// An answer whose reply was lost. A send that began shows that nixie took the approval.
function UnconfirmedOutcome(props: UnconfirmedOutcomeProps): ReactNode {
  const closed = useClosedSend(props);

  return closed.followed === null ? (
    <p role="status">
      nixie did not confirm your answer, and this no longer waits.{' '}
      <Link className={pageStyles.link} to="/activity">
        See Activity for how it ended.
      </Link>
    </p>
  ) : (
    <p role="status">{formatAnswer({ kind: 'answered', result: closed.followed }, 'approve')}</p>
  );
}

interface ReleasedOutcomeProps {
  readonly isForgotten: boolean;
  readonly choice: string;
  readonly actionID: string;
}

function ReleasedOutcome(props: ReleasedOutcomeProps): ReactNode {
  const followed = useFollowedSend({
    actionID: props.actionID,
    first: null,
    isForgotten: props.isForgotten,
    isFollowing: props.choice === 'approve',
  });

  return followed === null ? (
    <p role="status">
      {formatReleased(props.choice)}{' '}
      <Link className={pageStyles.link} to="/activity">
        See Activity for how it ended.
      </Link>
    </p>
  ) : (
    <p role="status">{formatAnswer({ kind: 'answered', result: followed }, props.choice)}</p>
  );
}
