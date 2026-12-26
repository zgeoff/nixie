import type { FinalOutcome } from '../../types.ts';

// Runs a record step's body only for a send that was done, and gives nothing back for any other end.
export async function whenDone<Sent, Result>(
  outcome: FinalOutcome<Sent>,
  record: (sent: Sent | null) => Promise<Result>,
): Promise<Result | undefined> {
  const recorded = outcome.kind === 'done' ? await record(outcome.sent) : undefined;

  return recorded;
}
