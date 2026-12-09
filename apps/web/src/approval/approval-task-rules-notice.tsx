import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useNixieClient } from '../utils/use-nixie-client';

export interface ApprovalTaskRulesNoticeProps {
  readonly proposalID: string;
}

interface UndoAnswer {
  readonly undone: readonly string[];
  readonly left: readonly { readonly ruleID: string }[];
}

// The notice after a yes to a job's rule changes, with a way to take that yes back. The host
// reverses only the rules the yes wrote that no one changed since, and names the rest.
export function ApprovalTaskRulesNotice(props: ApprovalTaskRulesNoticeProps): ReactNode {
  const nixie = useNixieClient();
  const [answer, setAnswer] = useState<UndoAnswer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const undo = useMutation({
    mutationFn: () =>
      nixie.client.rules.undoTaskRules({
        proposalID: props.proposalID,
        clientActionID: crypto.randomUUID(),
      }),
    onSuccess: (next) => {
      setAnswer(next);
    },
    onError: (error) => {
      setNotice(formatUndoRefusal(error));
    },
  });

  if (answer !== null) {
    return <p role="status">{formatUndone(answer)}</p>;
  }

  return (
    <div aria-label="Rules changed" role="status">
      <span>The job runs without asking now.</span>{' '}
      <button
        disabled={undo.isPending}
        name="undo-task-rules"
        onClick={() => {
          undo.mutate();
        }}
        type="button"
      >
        Undo
      </button>
      {notice === null ? null : <p role="alert">{notice}</p>}
    </div>
  );
}

function formatUndoRefusal(error: unknown): string {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    return 'This approval is gone, so nothing changed.';
  }

  return 'The undo did not finish. Try again.';
}

function formatUndone(answer: UndoAnswer): string {
  const left = answer.left.map((entry) => entry.ruleID).join(', ');

  if (left === '') {
    return 'Undone. The job asks again at each run.';
  }

  return `Undone, except the rules changed since: ${left}. Those stay as they are.`;
}
