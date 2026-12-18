import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildActKey } from '../act/build-act-query.ts';
import { runAct } from '../act/run-act.ts';
import { formatAsker } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildLaterTimes } from './build-later-times.ts';
import { canApproveQuestion } from './can-approve-question.ts';
import { collectEdits } from './collect-edits.ts';
import type { RuleOffer } from './find-rule-offer.ts';
import { findRuleOffer } from './find-rule-offer.ts';
import { formatAnswer } from './format-answer.ts';
import { formatQuestionReason } from './format-question-reason.ts';
import type { CardOutcome, PageAnswer } from './pick-question-cards.ts';
import { QuestionField } from './question-field.tsx';
import type { Question } from './types.ts';

export interface QuestionCardProps {
  readonly question: Question;

  // null while the question still waits for the owner
  readonly outcome: CardOutcome | null;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;
}

interface GivenAnswer {
  readonly choice: string;
  readonly laterUntilMs?: number;

  // the rule to save beside an approval
  readonly rule?: RuleOffer;
}

const card = css({
  backgroundColor: 'canvas',
  borderRadius: 'lg',
  borderWidth: '1px',
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  lineHeight: 'normal',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '3', sm: '4' },
  '& :is(button):focus-visible': {
    outline: '2px solid',
    outlineColor: 'link',
    outlineOffset: '2px',
  },
});

const title = css({
  fontSize: 'lg',
  fontWeight: 'semibold',
  lineHeight: 'snug',
  marginBottom: '1',
});

const meta = css({ color: 'textMuted', fontSize: 'sm' });

const fieldList = css({
  backgroundColor: 'surface',
  borderRadius: 'md',
  display: 'grid',
  fontSize: 'sm',
  gap: '2',
  padding: '3',
  '& > div': {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, min(28%, 8rem)) minmax(0, 1fr)',
    gap: '2',
  },
  '& dt': { color: 'textMuted', fontWeight: 'medium' },
  '& dd': { gridColumn: '2', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' },
});

const changed = css({
  borderColor: 'borderStrong',
  borderInlineStartWidth: '4px',
  fontSize: 'sm',
  paddingInlineStart: '3',
});

const controls = css({
  alignItems: 'flex-start',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  '& button': {
    borderRadius: 'md',
    borderWidth: '1px',
    borderColor: 'borderStrong',
    cursor: 'pointer',
    fontWeight: 'medium',
    minHeight: '11',
    paddingBlock: '2',
    paddingInline: '3',
    _hover: { textDecoration: 'underline' },
    _disabled: { cursor: 'not-allowed', opacity: '0.55', textDecoration: 'none' },
  },
  '& button[name=approve]': {
    backgroundColor: 'link',
    borderColor: 'link',
    color: 'canvas',
    fontWeight: 'semibold',
  },
});

// One question as a card. Its words come from the operation that drew the description, the rule
// that asked and the API's answer, never from a model's reply, and never the raw input. The answer
// names the description the owner saw, and the card says so when nixie drew a new one since.
export function QuestionCard(props: QuestionCardProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const actors = useActors();
  const question = props.question;
  const version = question.description.kind === 'drawn' ? question.description.version : null;
  const [shownVersion] = useState(version);
  const isChanged = version !== shownVersion;
  const credits = question.reason.kind === 'ruling' ? question.reason.reason.credits : [];
  const causeNames = useSubjectNames(question.cause);
  const creditNames = useSubjectNames(credits.map((credit) => credit.item));
  const [drafts, setDrafts] = useState<ReadonlyMap<string, string> | null>(null);
  const [note, setNote] = useState('');
  const fields = question.description.kind === 'drawn' ? question.description.value.fields : [];
  const edits = drafts === null ? [] : collectEdits(fields, drafts);
  const offer = edits.length === 0 ? findRuleOffer(question.reason) : null;

  const answer = useMutation({
    mutationFn: async (given: GivenAnswer) => {
      const words = note.trim();

      const result = await runAct(nixie, 'kernel.answer', {
        questionID: question.id,
        choice: given.choice,
        seenDescriptionVersion: version,
        ...(given.choice === 'approve' && edits.length > 0 ? { edits } : {}),
        ...(given.choice === 'approve' || words === '' ? {} : { note: words }),
        ...(given.laterUntilMs === undefined ? {} : { laterUntilMs: given.laterUntilMs }),
      });

      // Saved once the approval stands, so a card that changed leaves no rule behind.
      if (given.rule !== undefined && (result.kind === 'answered' || result.kind === 'kept')) {
        await runAct(nixie, 'rules.change', { kind: 'write', body: given.rule });
      }

      return result;
    },
    onSuccess: (result) => {
      props.onSettled(question, { kind: 'answered', answer: result });
    },
    onError: () => {
      props.onSettled(question, { kind: 'failed' });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: buildActKey('kernel.questions') });
    },
  });

  const isStale = answer.data?.kind === 'stale';
  const isApprovable = canApproveQuestion(question);
  const description = question.description.kind === 'drawn' ? question.description.value : null;

  return (
    <section aria-label={`Question ${question.operation}`} className={card}>
      <div>
        <p className={title}>{description?.sentence ?? question.operation}</p>
        <p className={meta}>
          {formatQuestionReason(question.reason)}.{' '}
          {formatAsker(question.actorID, actors.youID, actors.labels)} at{' '}
          <time dateTime={new Date(question.raisedAtMs).toISOString()}>
            {formatTime(question.raisedAtMs)}
          </time>
          .{causeNames.length === 0 ? null : <> It came from {causeNames.join(', then ')}.</>}
          {question.expiry === null ? null : (
            <>
              {' '}
              Answer by{' '}
              <time dateTime={new Date(question.expiry.atMs).toISOString()}>
                {formatTime(question.expiry.atMs)}
              </time>
              .
            </>
          )}
        </p>
        {description === null ? (
          <p className={meta}>nixie could not describe this action.</p>
        ) : (
          <p className={meta}>{question.operation}</p>
        )}
        {creditNames.length === 0 ? null : (
          <p className={meta}>Asked because of {creditNames.join(', ')}.</p>
        )}
      </div>
      {description === null || description.fields.length === 0 ? null : (
        <dl className={fieldList}>
          {description.fields.map((field, index) => (
            <div key={index}>
              <dt>{field.label}</dt>
              <dd>
                <QuestionField
                  draft={
                    drafts !== null && 'value' in field && field.edit?.kind === 'text'
                      ? (drafts.get(field.label) ?? field.value)
                      : null
                  }
                  field={field}
                  onDraft={(value) => {
                    setDrafts(new Map(drafts).set(field.label, value));
                  }}
                />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {props.outcome === null && (isChanged || isStale) ? (
        <div aria-label="What changed" className={changed} role="alert">
          <p>This changed after you opened it. Check it before you answer.</p>
        </div>
      ) : null}
      {props.outcome === null ? null : renderOutcome(props.outcome)}
      {props.outcome === null && answer.data?.kind === 'not-run' ? (
        <p role="status">{formatAnswer(answer.data)}</p>
      ) : null}
      {props.outcome === null && answer.isError ? (
        <p role="alert">{describeCallError(answer.error)}</p>
      ) : null}
      {props.outcome === null && !isApprovable ? (
        <p role="status">
          Approving this changes nothing, so approve is off. Reject it to dismiss it.
        </p>
      ) : null}
      {props.outcome === null ? (
        <div className={controls}>
          <input
            aria-label="A note for a no, or for later"
            maxLength={500}
            onChange={(event) => {
              setNote(event.target.value);
            }}
            placeholder="A note for a no, or for later"
            value={note}
          />
          {fields.some((field) => 'value' in field && field.edit?.kind === 'text') ? (
            <button
              onClick={() => {
                const next = drafts === null ? new Map<string, string>() : null;

                setDrafts(next);
              }}
              type="button"
            >
              {drafts === null ? 'Edit' : 'Cancel edit'}
            </button>
          ) : null}
          {offer === null ? null : (
            <button
              disabled={answer.isPending}
              onClick={() => {
                answer.mutate({ choice: 'approve', rule: offer });
              }}
              type="button"
            >
              Allow from now on
            </button>
          )}
          {question.choices.some((choice) => choice.choice === 'later')
            ? buildLaterTimes(new Date(nixie.now())).map((time) => (
                <button
                  disabled={answer.isPending}
                  key={time.label}
                  onClick={() => {
                    answer.mutate({ choice: 'later', laterUntilMs: time.atMs });
                  }}
                  type="button"
                >
                  {time.label}
                </button>
              ))
            : null}
          {question.choices
            .filter((choice) => choice.choice !== 'later')
            .map((choice) => (
              <button
                disabled={answer.isPending || (choice.choice === 'approve' && !isApprovable)}
                key={choice.choice}
                name={choice.choice}
                onClick={() => {
                  answer.mutate({ choice: choice.choice });
                }}
                type="button"
              >
                {(choice.choice === 'approve' ? description?.approveLabel : undefined) ??
                  choice.label}
              </button>
            ))}
        </div>
      ) : null}
    </section>
  );
}

function formatTime(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

const link = css({ color: 'link', textDecoration: 'underline' });

function renderOutcome(outcome: CardOutcome): ReactNode {
  return match(outcome)
    .with({ kind: 'answered' }, (answered) => <p role="status">{formatAnswer(answered.answer)}</p>)
    .with({ kind: 'unknown' }, () => (
      <p role="status">
        nixie did not confirm your answer, and this no longer waits.{' '}
        <Link className={link} to="/activity">
          See Activity for how it ended.
        </Link>
      </p>
    ))
    .exhaustive();
}
