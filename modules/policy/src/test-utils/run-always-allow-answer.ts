import { withWriteTransaction, writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { buildMockSharedProposal } from '@heynixie/proposals/test-utils';
import invariant from 'tiny-invariant';
import { buildActionProposalInput } from '../action/build-action-proposal-input';
import { makeActionProposalHandler } from '../action/make-action-proposal-handler';
import type { Rule, RuleEntry } from '../types';

export interface AskedCall {
  readonly tool: string;
  readonly input: Record<string, string | number | boolean>;
}

// Answers the ask of a call that no rule covers with "always allow", through the real proposal
// handler, and returns the rule that the handler stores, as the rules in force then hold it. Null
// when the handler stores none.
export async function runAlwaysAllowAnswer(asked: AskedCall): Promise<RuleEntry | null> {
  const started = await startTestLog();

  const stored: { id: string; rule: Omit<Rule, 'id'> }[] = [];

  const handler = makeActionProposalHandler({
    log: started.log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    readBodyFields: () => Promise.resolve({ status: 'none' }),
    writeThreadRecord: () => Promise.resolve(),
    writeRule: (_tx, written) => {
      stored.push({ id: written.ruleID, rule: written.rule });

      return Promise.resolve();
    },
    queueApproved: () => Promise.resolve('action-1'),
    readHeldAction: () => Promise.resolve(null),
    failHeld: () => Promise.resolve(),
    runAfterRule: () => Promise.resolve(),
    writeSuggestedRuleDecline: () => Promise.resolve(),
    runSuggestedRuleCheck: () => Promise.resolve(),
  });

  const proposed = buildActionProposalInput({
    definitions: { snapshotHash: 'snapshot-1' },
    thread: 'conversation',
    callSequence: 1,
    tool: asked.tool,
    effects: ['device'],
    cause: 'no_rule',
    input: asked.input,
    destinations: [],
  });

  const [written] = await writeRecords(started.log, [proposed.record]);

  invariant(written, 'the proposal is recorded');

  const row = buildMockSharedProposal({
    id: proposed.proposalID,
    thread: 'conversation',
    createdSequence: written.sequence,
    actionHash: proposed.actionHash,
    ruleHash: proposed.ruleHash,
  });

  await withWriteTransaction(started.writer, (tx) =>
    handler.approve({ tx, guard: () => Promise.resolve(), settle: () => Promise.resolve() }, row, {
      proposalID: row.id,
      actionHash: proposed.actionHash,
      choice: 'always_allow',
      ruleHash: proposed.ruleHash ?? 'missing',
      identityID: 'identity-1',
    }),
  );

  const [first] = stored;

  return first === undefined
    ? null
    : { id: first.id, revision: 1, rule: { id: first.id, ...first.rule } };
}
