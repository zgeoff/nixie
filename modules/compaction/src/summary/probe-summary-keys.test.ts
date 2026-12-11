import { expect, test } from 'bun:test';
import { writeRecords } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { probeSummaryKeys } from './probe-summary-keys';
import { removeSummaryKeys } from './remove-summary-keys';

async function setupTest() {
  return { log: await startTestLog() };
}

test('it gives false for a thread with no summary', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'another-task',
      payload: { throughSequence: 0 },
      erasable: { text: 'A summary on another thread.' },
    },
  ]);

  const isHeld = await probeSummaryKeys(ctx.log.log, 'conversation');

  expect(isHeld).toBe(false);
});

test("it gives true while the key store holds a summary's key", async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { throughSequence: 0 },
      erasable: { text: 'A summary of the harbour trip.' },
    },
  ]);

  const isHeld = await probeSummaryKeys(ctx.log.log, 'conversation');

  expect(isHeld).toBe(true);
});

test("it gives false once every summary's key is gone", async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { throughSequence: 0 },
      erasable: { text: 'A summary of the harbour trip.' },
    },
  ]);

  await removeSummaryKeys(ctx.log.log, 'conversation', null);

  const isHeld = await probeSummaryKeys(ctx.log.log, 'conversation');

  expect(isHeld).toBe(false);
});
