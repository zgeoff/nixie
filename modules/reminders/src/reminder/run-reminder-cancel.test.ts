import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { readTestTriggerRows } from '@heynixie/triggers/test-utils';
import { startTestReminders } from '../test-utils';
import { readReminderByShortID } from './read-reminder-by-short-id';
import { runReminderCancel } from './run-reminder-cancel';
import { writeReminderSet } from './write-reminder-set';

test('it records just one outcome when cancellation races a one-time fire', async () => {
  const ctx = await startTestReminders();

  const at = '2027-04-10T08:00:00.000Z';

  const reminder = await withWriteTransaction(ctx.writer, (tx) =>
    writeReminderSet(tx, ctx.reminders, {
      name: 'Seeds',
      note: 'Check the seedlings.',
      trigger: { at },
      origin: 'conversation',
    }),
  );

  const rows = await readTestTriggerRows(ctx);

  const [trigger] = rows.definitions;

  const fire = {
    triggerID: trigger?.definition_id ?? '',
    hash: trigger?.definition_hash ?? '',
    kind: 'at',
    scheduledFor: at,
  } as const;

  const [, result] = await Promise.all([
    ctx.fire(fire),
    runReminderCancel(ctx.reminders, reminder.shortID),
  ]);

  const stored = await readReminderByShortID(ctx.writer.db, reminder.shortID);

  const records = await readRecords(ctx.log, {
    afterSequence: 0,
    kinds: ['trigger.fired', 'reminder.cancelled'],
  });

  const fired = records[0]?.record.kind === 'trigger.fired';

  const expected = fired
    ? ({ kind: 'inactive', state: 'fired' } as const)
    : ({ kind: 'cancelled', shortID: reminder.shortID } as const);

  const state = fired ? 'fired' : 'cancelled';

  expect(records).toHaveLength(1);
  expect(result).toStrictEqual(expected);
  expect(stored?.state).toBe(state);
});
