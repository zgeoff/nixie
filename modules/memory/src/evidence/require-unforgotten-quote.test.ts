import { expect, test } from 'bun:test';
import { seedBegunPurge } from '../test-utils/seed-begun-purge';
import { startTestMemory } from '../test-utils/start-test-memory';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import { requireUnforgottenQuote } from './require-unforgotten-quote';

async function setupTest() {
  const memory = await startTestMemory();

  const sequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I take my coffee black',
    spans: [{ start: 0, end: 22, source: 'typed' }],
  });

  return { memory, sequence };
}

test('it refuses a record whose forget began, with the code of a removed event', async () => {
  const ctx = await setupTest();

  await seedBegunPurge(ctx.memory.log, { recordSequence: ctx.sequence, itemIDs: [] });

  const refusal = await requireUnforgottenQuote(ctx.memory.writer.db, ctx.sequence).catch(
    (error: unknown) => error,
  );

  expect(refusal).toMatchObject({ code: 'QUOTED_RECORD_FORGETTING' });
});

test('it lets a record through that no forget began on', async () => {
  const ctx = await setupTest();

  const other = await writeOwnerMessageRecord(ctx.memory.log, {
    thread: 'conversation',
    text: 'I like green tea',
    spans: [{ start: 0, end: 16, source: 'typed' }],
  });

  await seedBegunPurge(ctx.memory.log, { recordSequence: other, itemIDs: [] });

  const result = await requireUnforgottenQuote(ctx.memory.writer.db, ctx.sequence);

  expect(result).toBeUndefined();
});

test('it names the event in the refusal, and tells the model to write without it', async () => {
  const ctx = await setupTest();

  await seedBegunPurge(ctx.memory.log, { recordSequence: ctx.sequence, itemIDs: [] });

  const refusal = await requireUnforgottenQuote(ctx.memory.writer.db, ctx.sequence).catch(
    (error: unknown) => error,
  );

  expect(refusal).toMatchObject({
    message: `the event ${String(ctx.sequence)} was removed, so it cannot be cited. Write it again without that event`,
  });
});
