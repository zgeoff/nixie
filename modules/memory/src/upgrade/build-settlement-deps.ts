import type { Clock } from '@heynixie/clock';
import type { Definitions, Log, RecordInput } from '@heynixie/log/records';
import { buildProposeDeps } from '@heynixie/proposals';
import { readSettlementTarget, writeThreadRecordInTransaction } from '@heynixie/tasks/inbox';
import { conversationTaskID } from '@heynixie/tasks/task';
import type { Transaction } from 'kysely';

export interface SettlementDepsFacts {
  readonly log: Log;
  readonly clock: Pick<Clock, 'now'>;
  readonly definitions: () => Definitions;
}

// What the shared settlement needs to close a proposal and tell each proposer on its own thread.
export function buildSettlementDeps(facts: SettlementDepsFacts) {
  return {
    ...buildProposeDeps({
      log: facts.log,
      clock: facts.clock,
      definitions: facts.definitions,
    }),
    conversationThread: conversationTaskID,
    readSettlementTarget,
    writeThreadRecord: (tx: Transaction<unknown>, input: RecordInput) =>
      writeThreadRecordInTransaction(tx, { log: facts.log }, input),
  };
}
