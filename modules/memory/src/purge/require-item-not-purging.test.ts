import { expect, test } from 'bun:test';
import { buildMockProvenance } from '../test-utils/build-mock-provenance';
import { buildMockWriteCaller } from '../test-utils/build-mock-write-caller';
import { seedBegunPurge } from '../test-utils/seed-begun-purge';
import { startTestMemory } from '../test-utils/start-test-memory';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';

async function setupTest() {
  const memory = await startTestMemory();

  const sequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I take my coffee black',
    spans: [{ start: 0, end: 22, source: 'typed' }],
  });

  const otherSequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I like green tea',
    spans: [{ start: 0, end: 16, source: 'typed' }],
  });

  const item = await memory.store.remember({
    text: 'Drinks tea',
    provenance: buildMockProvenance(),
  });

  return { memory, sequence, otherSequence, item };
}

test('it refuses a write for an item whose purge is unfinished, and writes no version', async () => {
  const ctx = await setupTest();

  await seedBegunPurge(ctx.memory.log, {
    recordSequence: ctx.sequence,
    itemIDs: [ctx.item.itemID],
  });

  const write = ctx.memory.store.writes.remember({
    text: 'Drinks green tea',
    eventIDs: [ctx.otherSequence],
    target: ctx.item,
    caller: buildMockWriteCaller(),
  });

  const error = await write.catch((error_: unknown) => error_);
  const history = await ctx.memory.store.readHistory(ctx.item.itemID);

  expect(error).toMatchObject({ code: 'ITEM_PURGING' });
  expect(history?.versions).toHaveLength(1);
});

test('it refuses a label edit for an item whose purge is unfinished', async () => {
  const ctx = await setupTest();

  await seedBegunPurge(ctx.memory.log, {
    recordSequence: ctx.sequence,
    itemIDs: [ctx.item.itemID],
  });

  const write = ctx.memory.store.writes.editLabels({
    target: ctx.item,
    labels: { gist: 'tea', topic: 'drinks', triggers: [] },
    caller: buildMockWriteCaller(),
  });

  const error = await write.catch((error_: unknown) => error_);

  expect(error).toMatchObject({ code: 'ITEM_PURGING' });
});
