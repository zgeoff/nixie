import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildMockWriteCaller } from '../test-utils/build-mock-write-caller';
import { seedMemoryProposal } from '../test-utils/seed-memory-proposal';
import { startTestMemory } from '../test-utils/start-test-memory';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';

async function setupTest() {
  const memory = await startTestMemory();

  return { memory };
}

test("it reads a turn's notice with each item as it now stands", async () => {
  const ctx = await setupTest();

  const sequence = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I swim at dawn and I keep bees',
    spans: [{ start: 0, end: 30, source: 'typed' }],
  });

  const swims = await ctx.memory.store.writes.remember({
    text: 'Swims at dawn',
    eventIDs: [sequence],
    caller: buildMockWriteCaller(),
  });

  const bees = await ctx.memory.store.writes.remember({
    text: 'Keeps bees',
    eventIDs: [sequence],
    caller: buildMockWriteCaller(),
  });

  invariant(swims.status === 'applied' && bees.status === 'applied');

  await ctx.memory.store.retire({
    target: { itemID: bees.itemID, version: 1 },
    provenance: { origin: 'owner', source: 'owner', taskID: null, proposalID: null, checks: null },
  });

  const notices = await ctx.memory.store.view.readNotices('conversation');

  expect(notices).toMatchObject([
    {
      noticeKey: `turn/conversation/${String(sequence)}`,
      kind: 'turn',
      messageSequence: sequence,
      remembered: 2,
      retired: 0,
      proposed: 0,
      entries: [
        {
          itemID: swims.itemID,
          change: 'created',
          version: 1,
          item: { version: 1, state: 'active', change: 'created', text: 'Swims at dawn' },
        },
        {
          itemID: bees.itemID,
          change: 'created',
          version: 1,
          item: { version: 2, state: 'retired', change: 'retired', text: 'Keeps bees' },
        },
      ],
    },
  ]);
});

test('it reads no notice for a thread with no writes', async () => {
  const ctx = await setupTest();
  const notices = await ctx.memory.store.view.readNotices('conversation');

  expect(notices).toStrictEqual([]);
});

test('it reads a proposed entry with no item while its item does not exist yet', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'Remind me later',
    spans: [{ start: 0, end: 15, source: 'typed' }],
  });

  await seedMemoryProposal(ctx.memory, {
    text: 'Likes jazz',
    noticeKey: `turn/conversation/${String(message)}`,
  });

  const notices = await ctx.memory.store.view.readNotices('conversation');

  expect(notices).toMatchObject([
    { proposed: 1, entries: [{ change: 'proposed', version: null, item: null }] },
  ]);
});

test('it shows a notice entry at the revision the item had when its text was written', async () => {
  const ctx = await setupTest();

  const message = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'The piano is tuned each March. Actually each April.',
    spans: [{ start: 0, end: 51, source: 'typed' }],
  });

  const written = await ctx.memory.store.writes.remember({
    text: 'The piano is tuned each March',
    eventIDs: [message],
    caller: buildMockWriteCaller(),
  });

  invariant(written.status === 'applied');

  await ctx.memory.store.writes.editLabels({
    target: { itemID: written.itemID, version: 1 },
    labels: { gist: 'piano tuning', topic: 'home', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  const edited = await ctx.memory.store.writes.remember({
    text: 'The piano is tuned each April',
    eventIDs: [message],
    target: { itemID: written.itemID, version: 2 },
    caller: buildMockWriteCaller(),
  });

  invariant(edited.status === 'applied');

  const [notice] = await ctx.memory.store.view.readNotices('conversation');

  expect(notice?.entries.map((entry) => [entry.version, entry.item?.version])).toStrictEqual([
    [1, 3],
    [null, 3],
    [3, 3],
  ]);
});
