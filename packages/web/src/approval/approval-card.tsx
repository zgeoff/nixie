import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import type { Hold, HoldAnswer } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatAnswer } from './format-answer.ts';
import { formatHoldActor } from './format-hold-actor.ts';

export interface ApprovalCardProps {
  readonly hold: Hold;

  // set once this page answered the hold, which then leaves the list of held calls
  readonly answer: HoldAnswer | null;
  readonly onAnswered: (hold: Hold, answer: HoldAnswer) => void;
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

// One held call as a card. Its words come from the rule that held it and the API's answer, never
// from a model's reply. The API never shows a held call's input, since it can quote private words.
export function ApprovalCard(props: ApprovalCardProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const hold = props.hold;

  const answer = useMutation(
    nixie.queryUtils.approvals.answer.mutationOptions({
      onSuccess: (result) => {
        props.onAnswered(hold, result);
      },
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: nixie.queryUtils.approvals.key() });
      },
    }),
  );

  const isAnswered = props.answer !== null;

  return (
    <section aria-label={`Held call ${hold.operation}`} className={card}>
      <div>
        <p className={title}>{hold.operation}</p>
        <p className={meta}>
          {hold.reason}. {formatHoldActor(hold.actor)} at{' '}
          <time dateTime={new Date(hold.atMs).toISOString()}>{formatTime(hold.atMs)}</time>.
        </p>
      </div>
      {props.answer === null ? null : <p role="status">{formatAnswer(props.answer)}</p>}
      {answer.isError ? <p role="alert">{describeCallError(answer.error)}</p> : null}
      {isAnswered ? null : (
        <div className={controls}>
          <button
            disabled={answer.isPending}
            name="approve"
            onClick={() => {
              answer.mutate({ holdID: hold.holdID, verdict: 'approve' });
            }}
            type="button"
          >
            Approve
          </button>
          <button
            disabled={answer.isPending}
            name="reject"
            onClick={() => {
              answer.mutate({ holdID: hold.holdID, verdict: 'reject' });
            }}
            type="button"
          >
            Reject
          </button>
        </div>
      )}
    </section>
  );
}

function formatTime(atMs: number): string {
  return new Date(atMs).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
