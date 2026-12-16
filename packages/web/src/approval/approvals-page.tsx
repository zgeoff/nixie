import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import type { Hold } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ApprovalCard } from './approval-card.tsx';
import type { AnswerResult, TrackedHold } from './pick-approval-cards.ts';
import { pickApprovalCards } from './pick-approval-cards.ts';

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const muted = css({ color: 'textMuted' });

export function ApprovalsPage(): ReactNode {
  const nixie = useNixieClient();
  const approvals = useQuery(nixie.queryUtils.approvals.list.queryOptions({ input: {} }));

  // A hold this page answered keeps its card, with how it ended, until the owner leaves the page.
  const [tracked, setTracked] = useState<readonly TrackedHold[]>([]);
  const cards = pickApprovalCards(approvals.data?.holds ?? [], tracked);

  const onSettled = (hold: Hold, result: AnswerResult): void => {
    setTracked((current) => [...current, { hold, result }]);
  };

  return (
    <main className={page}>
      <h1 className={heading}>Approvals</h1>
      {approvals.isPending ? <p className={muted}>Loading the held calls…</p> : null}
      {approvals.isError ? (
        <p role="alert">
          The held calls did not load. {describeCallError(approvals.error)}{' '}
          <button
            onClick={() => {
              void approvals.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {approvals.isSuccess && cards.length === 0 ? (
        <p className={muted}>Nothing waits for your approval.</p>
      ) : null}
      {cards.map((card) => (
        <ApprovalCard
          hold={card.hold}
          key={card.hold.holdID}
          onSettled={onSettled}
          outcome={card.outcome}
        />
      ))}
    </main>
  );
}
