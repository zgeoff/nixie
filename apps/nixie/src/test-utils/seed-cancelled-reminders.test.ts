import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { copyRemindersStore } from './copy-reminders-store.ts';
import { seedCancelledReminders } from './seed-cancelled-reminders.ts';

test('it cancels each waiting reminder of a saved store and leaves the delivered one', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-cancel-reminders-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const files = await copyRemindersStore(folder, 'waiting');

  await seedCancelledReminders(files.dataPath);

  const states = readTableRows(files.dataPath, 'reminders_items').map((row) => row['state']);

  expect(states.toSorted()).toStrictEqual(['cancelled', 'cancelled', 'cancelled', 'delivered']);
});
