import { expect, test } from 'bun:test';
import { startTestLog } from '@heynixie/log/test-utils';
import { buildTestDestination } from '../test-utils';
import { buildReminderOperations } from './build-reminder-operations';

async function setupTest() {
  const testLog = await startTestLog();

  return {
    operations: buildReminderOperations({
      log: testLog.log,
      destination: buildTestDestination().destination,
    }).operations,
  };
}

test.each([
  { name: 'an object with a field', input: { limit: 5 } },
  { name: 'a string', input: 'all' },
  { name: 'null', input: null },
])('#parse refuses $name', async (row) => {
  const ctx = await setupTest();

  expect(ctx.operations['reminders.pending'].parse(row.input)).toStrictEqual({
    kind: 'invalid',
    issue: 'send an empty object',
  });
});

test('#parse takes an empty object', async () => {
  const ctx = await setupTest();

  expect(ctx.operations['reminders.deliver_due'].parse({})).toStrictEqual({
    kind: 'valid',
    input: {},
  });
});
