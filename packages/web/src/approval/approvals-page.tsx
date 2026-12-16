import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import type { Hold, HoldAnswer } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ApprovalCard } from './approval-card.tsx';

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

// A hold this page answered keeps its card, with how it ended, until the owner leaves the page.
interface AnsweredHold {
  readonly hold: Hold;
  readonly answer: HoldAnswer;
}

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const muted = css({ color: 'textMuted' });

export function ApprovalsPage(): ReactNode {
  const nixie = useNixieClient();
  const approvals = useQuery(nixie.queryUtils.approvals.list.queryOptions({ input: {} }));
  const [answered, setAnswered] = useState<readonly AnsweredHold[]>([]);

  const answeredIDs = new Set(answered.map((entry) => entry.hold.holdID));

  const waiting = approvals.data?.holds.filter((hold) => !answeredIDs.has(hold.holdID)) ?? [];

  const onAnswered = (hold: Hold, answer: HoldAnswer): void => {
    setAnswered((current) => [...current, { hold, answer }]);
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
      {approvals.isSuccess && waiting.length === 0 && answered.length === 0 ? (
        <p className={muted}>Nothing waits for your approval.</p>
      ) : null}
      {waiting.map((hold) => (
        <ApprovalCard answer={null} hold={hold} key={hold.holdID} onAnswered={onAnswered} />
      ))}
      {answered.map((entry) => (
        <ApprovalCard
          answer={entry.answer}
          hold={entry.hold}
          key={entry.hold.holdID}
          onAnswered={onAnswered}
        />
      ))}
    </main>
  );
}
