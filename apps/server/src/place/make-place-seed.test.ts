import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeReminderSet } from '@heynixie/reminders';
import { buildReminderTriggerID } from '@heynixie/triggers/source';
import { readTestTriggerRows } from '@heynixie/triggers/test-utils';
import { startPlacesHarness } from '../test-utils/start-places-harness';

test('it keeps a reminder armed when a place changes', async () => {
  const ctx = await startPlacesHarness();

  const reminder = await withWriteTransaction(ctx.log.writer, (tx) =>
    writeReminderSet(tx, ctx.places, {
      name: 'Glaze',
      note: 'Check the glaze samples.',
      trigger: { at: '2099-06-15T10:00:00Z' },
      origin: 'conversation',
    }),
  );

  await ctx.setLevel({
    key: { kind: 'address', address: 'studio@example.org' },
    level: 'known',
    name: 'Studio',
  });

  const rows = await readTestTriggerRows(ctx);

  expect(rows.definitions).toContainEqual(
    expect.objectContaining({
      definition_id: buildReminderTriggerID(reminder.reminderID),
      definition_hash: expect.any(String),
    }),
  );
});
