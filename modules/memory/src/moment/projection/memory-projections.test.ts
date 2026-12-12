import { expect, test } from 'bun:test';
import { runProjectionRebuild, writeRecords } from '@heynixie/log/records';
import { buildMockWriteCaller } from '../../test-utils/build-mock-write-caller';
import { readMemoryRows } from '../../test-utils/read-memory-rows';
import { seedMemoryProposal } from '../../test-utils/seed-memory-proposal';
import { startTestMemory } from '../../test-utils/start-test-memory';
import { writeOwnerMessageRecord } from '../../test-utils/write-owner-message-record';
import type { MemoryTables } from '../../types';

async function setupTest() {
  const memory = await startTestMemory();

  return { memory, db: memory.writer.db.$extendTables<MemoryTables>() };
}

test('it gives an item whose record holds no short ID the one its UUID gives, as the backfill does', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.memory.log, [
    {
      kind: 'memory.version_added',
      definitions: { snapshotHash: 'sha256:test' },
      payload: {
        itemID: '3f6c1a52-8e0b-4d7a-9c21-5b7e4f0d9a13',
        version: 1,
        change: 'created',
        state: 'active',
        sealed: 'c2VhbGVk',
        evidence: null,
        intentEvidence: null,
        origin: 'owner',
        source: 'owner',
        taskID: null,
        proposalID: null,
        checks: null,
      },
    },
  ]);

  const rows = await readMemoryRows(ctx.db);

  expect(rows.items).toMatchObject([
    { item_id: '3f6c1a52-8e0b-4d7a-9c21-5b7e4f0d9a13', short_id: 'as2nducz6x' },
  ]);
});

test('it rebuilds an edited, retired and undone item equal to the live rows', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Lives on Elm Street',
    evidenceQuote: 'my flat on Elm Street',
    evidence: { recordSequence: 4, start: 3, end: 21 },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const moved = await ctx.memory.store.remember({
    text: 'Lives on Oak Avenue',
    target: item,
    provenance: {
      origin: 'task',
      source: 'owner',
      taskID: 'task-1',
      proposalID: 'p-1',
      checks: { quote: 'pass' },
    },
  });

  const retired = await ctx.memory.store.retire({
    target: moved,
    intentQuote: 'I moved out',
    intentEvidence: { recordSequence: 9, start: 2, end: 13 },
    provenance: {
      origin: 'conversation',
      source: 'owner',
      taskID: 'conversation',
      proposalID: null,
      checks: null,
    },
  });

  await ctx.memory.store.undo({
    target: retired,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const live = await readMemoryRows(ctx.db);

  await runProjectionRebuild(ctx.memory.log);

  const rebuilt = await readMemoryRows(ctx.db);

  expect(live.versions).toHaveLength(4);
  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds pinned, unpinned and forgotten items equal to the live rows', async () => {
  const ctx = await setupTest();

  const pinned = await ctx.memory.store.remember({
    text: 'Goes by Sam',
    isPinned: true,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const forgotten = await ctx.memory.store.remember({
    text: 'Allergic to hazelnuts',
    isPinned: true,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.pin({
    itemID: pinned.itemID,
    isPinned: false,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.forget({
    target: forgotten,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const live = await readMemoryRows(ctx.db);

  await runProjectionRebuild(ctx.memory.log);

  const rebuilt = await readMemoryRows(ctx.db);

  expect(live.items.map((row) => row.state)).toIncludeSameMembers(['active', 'forgotten']);
  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds a restored item equal to the live rows', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Lives on Elm Street',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const retired = await ctx.memory.store.retire({
    target: item,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  await ctx.memory.store.restore({
    target: retired,
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const live = await readMemoryRows(ctx.db);

  await runProjectionRebuild(ctx.memory.log);

  const rebuilt = await readMemoryRows(ctx.db);

  expect(live.versions).toHaveLength(3);
  expect(rebuilt).toStrictEqual(live);
});

test('it rebuilds an item after a subject change equal to the live rows, its sources included', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'The owner calls the kettle Captain Steam',
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'You and I call the kettle Captain Steam',
    spans: [{ start: 0, end: 39, source: 'typed' }],
  });

  const outcome = await ctx.memory.store.writes.remember({
    text: 'The owner and the assistant call the kettle Captain Steam',
    eventIDs: [message],
    target: item,
    subject: 'shared',
    caller: buildMockWriteCaller(),
  });

  const live = await readMemoryRows(ctx.db);
  const liveVersions = await ctx.db.selectFrom('memory_versions').selectAll().execute();

  await runProjectionRebuild(ctx.memory.log);

  const rebuilt = await readMemoryRows(ctx.db);
  const rebuiltVersions = await ctx.db.selectFrom('memory_versions').selectAll().execute();

  expect(outcome.status).toBe('applied');
  expect(live.items).toMatchObject([{ subject: 'shared', version: 2 }]);

  expect(liveVersions.map((version) => version.sources)).toStrictEqual([
    null,
    JSON.stringify([{ eventID: message, kind: 'owner_message', tool: null, task: null }]),
  ]);

  expect(rebuilt).toStrictEqual(live);
  expect(rebuiltVersions).toStrictEqual(liveVersions);
});

test('it rebuilds the rows of an open proposal that an older release wrote equal to the live rows', async () => {
  const ctx = await setupTest();

  await seedMemoryProposal(ctx.memory, { text: 'Grows chillies indoors' });

  const readProposals = () =>
    ctx.db.selectFrom('memory_proposals').selectAll().orderBy('proposal_id').execute();

  const live = await readProposals();

  await runProjectionRebuild(ctx.memory.log);

  expect(live).toHaveLength(1);

  const awaited = await readProposals();

  expect(awaited).toStrictEqual(live);
});
