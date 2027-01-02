import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../design/disclosure/disclosure.tsx';
import { formatSentenceStart } from '../utils/format-sentence-start.ts';
import { pickField } from '../utils/pick-field.ts';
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
  readonly original: { readonly label: string; readonly value: string } | undefined;

  // whether nixie could draw what the action does
  readonly isDescribed: boolean;
  readonly isPutOff: boolean;

  // whether the question still waits, so the time it lapses matters
  readonly isWaiting: boolean;
}

const meta = css({ color: 'text.muted', textStyle: 'note' });

const dates = css({
  textStyle: 'note',
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: '5',
  rowGap: '2',
  '& > div': { display: 'grid', minWidth: '0', gap: '0.5' },
  '& dt': { textStyle: 'noteStrong' },
  '& time': { color: 'text.muted', fontVariantNumeric: 'tabular-nums' },
});

const mark = css({
  display: 'inline-flex',
  alignItems: 'center',
  textStyle: 'tapLabel',
  gap: '2',
  _before: {
    content: '""',
    width: '12px',
    height: '12px',
    borderWidth: 'picture',
    borderColor: 'border.block',
    borderRadius: '4px',
    backgroundColor: 'bright.pink',
    transform: 'rotate(-7deg)',
  },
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

  const reason = question.reason;
  const detail = reason.kind === 'ruling' ? reason.reason.detail : undefined;
  const takes = pickField(detail, 'answerTakes');
  const noRule = pickField(pickField(detail, 'held'), 'by') === 'no-rule';
  const needsTap = isTapWait(question) || takes === 'every-time';
  const asks = takes === 'recent' ? 'Needs a recent passkey tap' : 'Always asks';

  return (
    <div className={css({ display: 'grid', gap: '2.5', minWidth: '0' })}>
      {isKindKnown && reason.kind === 'ruling' && !isRoutineQuestion(question) ? (
        <p className={mark}>{needsTap ? 'Needs your tap' : asks}</p>
      ) : null}
      <p className={css({ textStyle: 'reason' })}>
        {formatSentenceStart(formatQuestionReason(reason))}
      </p>
      <dl className={dates}>
        <div>
          <dt>{names.asker}</dt>
          <dd>
            <time dateTime={new Date(question.raisedAtMs).toISOString()}>
              {formatTime(question.raisedAtMs)}
            </time>
          </dd>
        </div>
        {question.laterUntilMs === null || !props.isPutOff ? null : (
          <div>
            <dt>Put off until</dt>
            <dd>
              <time dateTime={new Date(question.laterUntilMs).toISOString()}>
                {formatTime(question.laterUntilMs)}
              </time>
            </dd>
          </div>
        )}
        {question.expiry === null || !props.isWaiting ? null : (
          <div>
            <dt>{formatLapsesIn(question.expiry.atMs, nowMs)}</dt>
            <dd>
              <time dateTime={new Date(question.expiry.atMs).toISOString()}>
                {formatTime(question.expiry.atMs)}
              </time>
            </dd>
          </div>
        )}
      </dl>
      <Disclosure label="Technical details" className={css({ minWidth: '0', textStyle: 'note' })}>
        {props.original === undefined ? null : (
          <p className={css({ marginBottom: '2' })}>
            <strong>Recorded {props.original.label}</strong> {props.original.value}
          </p>
        )}
        <CardCauses question={question} causes={names.causes} />
        {noRule && reason.kind === 'ruling' ? (
          <p className={css({ marginTop: '2' })}>{reason.reason.text}</p>
        ) : null}
      </Disclosure>
      <SendChecks reason={question.reason} />
      {props.isDescribed ? null : (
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
