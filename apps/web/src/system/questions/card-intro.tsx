import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';
import { useEachMinute } from '../utils/use-each-minute.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { CardCauses } from './card-causes.tsx';
import { collectFailedConditions } from './collect-failed-conditions.ts';
import { formatLapsesIn } from './format-lapses-in.ts';
import { formatQuestionReason } from './format-question-reason.ts';
import { isRoutineQuestion } from './is-routine-question.ts';
import { isTapWait } from './is-tap-wait.ts';
import { SendChecks } from './send-checks.tsx';
import type { Question } from './types.ts';
import type { CardNames } from './use-card-names.ts';

export interface CardIntroProps {
  readonly question: Question;
  readonly names: CardNames;

  // whether nixie could draw what the action does
  readonly isDescribed: boolean;
  readonly isPutOff: boolean;

  // whether the question still waits, so the time it lapses matters
  readonly isWaiting: boolean;
}

const meta = css({ color: 'text.muted', textStyle: 'reason' });

const mark = css({
  borderColor: 'borderStrong',
  borderRadius: 'full',
  borderWidth: '1px',
  fontSize: 'xs',
  paddingBlock: '0.5',
  paddingInline: '2',
});

// Why nixie asks, who asked, what it came from and how long the card has left.
export function CardIntro(props: CardIntroProps): ReactNode {
  const question = props.question;
  const names = props.names;
  const nixie = useNixieClient();
  const [nowMs, setNowMs] = useState(() => nixie.now());
  const failedConditions = collectFailedConditions(question);

  // An ended question needs a readable description to identify routine approvals.
  const isKindKnown = props.isWaiting || question.description.kind === 'drawn';

  useEachMinute(() => {
    setNowMs(nixie.now());
  });

  return (
    <div>
      <p className={meta}>
        {isKindKnown &&
        question.reason.kind === 'ruling' &&
        !isRoutineQuestion(question) &&
        !isTapWait(question) ? (
          <>
            <strong className={mark}>Always asks</strong>{' '}
          </>
        ) : null}
        {formatSentenceStart(formatQuestionReason(question.reason))} {names.asker} at{' '}
        <time dateTime={new Date(question.raisedAtMs).toISOString()}>
          {formatTime(question.raisedAtMs)}
        </time>
        .
        {question.laterUntilMs === null || !props.isPutOff ? null : (
          <>
            {' '}
            You put it off until{' '}
            <time dateTime={new Date(question.laterUntilMs).toISOString()}>
              {formatTime(question.laterUntilMs)}
            </time>
            .
          </>
        )}
        {question.expiry === null || !props.isWaiting ? null : (
          <>
            {' '}
            {formatLapsesIn(question.expiry.atMs, nowMs)}, on{' '}
            <time dateTime={new Date(question.expiry.atMs).toISOString()}>
              {formatTime(question.expiry.atMs)}
            </time>
            .
          </>
        )}
      </p>
      <CardCauses causes={names.causes} />
      <SendChecks reason={question.reason} />
      {props.isDescribed ? (
        <p className={meta}>{question.operation}</p>
      ) : (
        <p className={meta}>The details of this action are gone, so nixie can only reject it.</p>
      )}
      {names.credits.length === 0 ? null : (
        <p className={meta}>Asked because of {names.credits.join(', ')}.</p>
      )}
      {failedConditions.length === 0 ? null : (
        <ul aria-label="Conditions that failed" className={meta}>
          {failedConditions.map((failed, index) => (
            <li key={index}>
              The condition of the rule <code>{failed.rule}</code> failed with the error{' '}
              <code>{failed.code}</code>.
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatTime(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
