import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import type { ProposeInput } from '../propose/propose-in-transaction';
import { proposeInTransaction } from '../propose/propose-in-transaction';
import { withdrawInTransaction } from '../propose/withdraw-in-transaction';
import { readProposal } from '../rows/read-proposal';
import { startTestProposals } from '../test-utils/start-test-proposals';
import { writeProposalSeen } from './write-proposal-seen';

async function setupTest() {
  const proposals = await startTestProposals({ families: ['skill'] });

  const base: ProposeInput = {
    family: 'skill',
    kind: 'internal_change',
    cause: 'skill_write',
    riskClass: 'routine',
    actionHash: 'hash-a',
    ruleHash: null,
    thread: 'conversation',
    taskID: null,
    deadlineAt: null,
    sameThing: null,
  };

  return {
    ...proposals,
    propose: () =>
      withWriteTransaction(proposals.log.writer, (tx) =>
        proposeInTransaction(proposals.deps, tx, base),
      ),
    readFirstSeenAt: async (proposalID: string) => {
      const row = await readProposal(proposals.log.writer.db, proposalID);

      return row?.firstSeenAt;
    },
    readSeen: () => readRecords(proposals.log, { afterSequence: 0, kinds: ['proposals.seen'] }),
  };
}

test('#writeProposalSeen stores the time of the first sighting on the row', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose();

  ctx.clock.advance(5000);

  const seenAtMs = ctx.clock.now();

  const outcome = await writeProposalSeen(ctx.deps, proposed.proposalID);
  const firstSeenAt = await ctx.readFirstSeenAt(proposed.proposalID);

  expect([outcome, firstSeenAt]).toStrictEqual(['recorded', seenAtMs]);
});

test('#writeProposalSeen keeps the first time when a second sighting follows', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose();

  await writeProposalSeen(ctx.deps, proposed.proposalID);

  const firstMs = ctx.clock.now();

  ctx.clock.advance(60_000);

  const outcome = await writeProposalSeen(ctx.deps, proposed.proposalID);
  const firstSeenAt = await ctx.readFirstSeenAt(proposed.proposalID);
  const records = await ctx.readSeen();

  expect([outcome, firstSeenAt, records.length]).toStrictEqual(['kept', firstMs, 1]);
});

test('#writeProposalSeen writes nothing for a closed row', async () => {
  const ctx = await setupTest();
  const proposed = await ctx.propose();

  await withWriteTransaction(ctx.log.writer, (tx) =>
    withdrawInTransaction(ctx.deps, tx, proposed.proposalID, { byProposer: true }),
  );

  const outcome = await writeProposalSeen(ctx.deps, proposed.proposalID);
  const records = await ctx.readSeen();

  expect([outcome, records.length]).toStrictEqual(['kept', 0]);
});

test('#writeProposalSeen reports an unknown row', async () => {
  const ctx = await setupTest();
  const outcome = await writeProposalSeen(ctx.deps, 'no-such-row');

  expect(outcome).toBe('not_found');
});
