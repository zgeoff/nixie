import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import type { Hold } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { canApproveCard } from './can-approve-card.ts';
import { formatAnswer } from './format-answer.ts';
import { formatHoldActor } from './format-hold-actor.ts';
import { formatHoldContext } from './format-hold-context.ts';
import type { AnswerResult, CardOutcome } from './pick-approval-cards.ts';

export interface ApprovalCardProps {
  readonly hold: Hold;

  // null while the hold still waits for the owner
  readonly outcome: CardOutcome | null;
  readonly onSettled: (hold: Hold, result: AnswerResult) => void;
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

// One held call as a card. Its words come from the feature that owns the call, the rule that held
// it and the API's answer, never from a model's reply, and never the raw input. The approval names
// the card the owner saw, and the card says so when nixie drew a new one since the page opened.
export function ApprovalCard(props: ApprovalCardProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const hold = props.hold;
  const [shownHash] = useState(hold.cardHash);
  const isChanged = hold.cardHash !== shownHash;

  const answer = useMutation(
    nixie.queryUtils.approvals.answer.mutationOptions({
      onSuccess: (result) => {
        props.onSettled(hold, { kind: 'answered', answer: result });
      },
      onError: (error) => {
        // the list reads again below, and the new card shows with a warning
        if (error instanceof ORPCError && error.code === 'CARD_STALE') {
          return;
        }

        const isClosed = error instanceof ORPCError && error.code === 'CLOSED';

        const result: AnswerResult = isClosed
          ? { kind: 'closed', text: describeCallError(error) }
          : { kind: 'failed' };

        props.onSettled(hold, result);
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: nixie.queryUtils.approvals.key() });
      },
    }),
  );

  const context = formatHoldContext(hold.context);
  const isApprovable = hold.card === null || canApproveCard(hold.card);
  const isStale = answer.error instanceof ORPCError && answer.error.code === 'CARD_STALE';

  return (
    <section aria-label={`Held call ${hold.operation}`} className={card}>
      <div>
        <p className={title}>{hold.card?.sentence ?? hold.operation}</p>
        <p className={meta}>
          {hold.reason}. {formatHoldActor(hold.actor)} at{' '}
          <time dateTime={new Date(hold.atMs).toISOString()}>{formatTime(hold.atMs)}</time>.
          {context === null ? null : <> {context}</>}
        </p>
        {hold.card === null ? null : <p className={meta}>{hold.operation}</p>}
      </div>
      {hold.card === null || hold.card.fields.length === 0 ? null : (
        <dl className={fieldList}>
          {hold.card.fields.map((field, index) => (
            <div key={index}>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {props.outcome === null && isChanged ? (
        <div aria-label="What changed" className={changed} role="alert">
          <p>This changed after you opened it. Check it before you answer.</p>
        </div>
      ) : null}
      {props.outcome === null ? null : renderOutcome(props.outcome)}
      {props.outcome === null && answer.isError && !(isStale && isChanged) ? (
        <p role="alert">{describeCallError(answer.error)}</p>
      ) : null}
      {props.outcome === null && !isApprovable ? (
        <p role="status">
          Approving this changes nothing, so approve is off. Reject the call to dismiss it.
        </p>
      ) : null}
      {props.outcome === null ? (
        <div className={controls}>
          <button
            disabled={answer.isPending || !isApprovable}
            name="approve"
            onClick={() => {
              answer.mutate({ holdID: hold.holdID, verdict: 'approve', cardHash: hold.cardHash });
            }}
            type="button"
          >
            {hold.card?.approveLabel ?? 'Approve'}
          </button>
          <button
            disabled={answer.isPending}
            name="reject"
            onClick={() => {
              answer.mutate({ holdID: hold.holdID, verdict: 'reject', cardHash: hold.cardHash });
            }}
            type="button"
          >
            Reject
          </button>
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
    .with({ kind: 'closed' }, (closed) => <p role="status">{closed.text}</p>)
    .with({ kind: 'unknown' }, () => (
      <p role="status">
        nixie did not confirm your answer, and this call no longer waits.{' '}
        <Link className={link} to="/activity">
          See Activity for how it ended.
        </Link>
      </p>
    ))
    .exhaustive();
}
