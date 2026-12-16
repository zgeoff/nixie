import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';
import { buildV1ReminderSource } from './build-v1-reminder-source';
import { seedV1Source } from './seed-v1-source';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'seed-v1-source-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const opened = openSqliteStore(join(folder, 'v1.db'));

  invariant(opened.kind === 'opened', 'the v1 copy opens');

  onTestFinished(() => {
    opened.store.close();
  });

  return { store: opened.store };
}

test('it writes the reminder rows and reads them back through the source', () => {
  const ctx = setupTest();

  const data = buildV1ReminderSource(
    [
      {
        reminderID: '00000000-0000-4000-8000-000000000001',
        shortID: 'aa1',
        name: 'Water the ferns',
        note: '',
        at: '2027-01-02T09:00:00.000Z',
        setAtMs: 1000,
        after: 'fired',
      },
    ],
    { movesCount: 1, sourcesCount: 2, headAtMs: 5000 },
  );

  const source = seedV1Source(ctx.store, data);

  expect({
    head: source.head,
    reminders: source.all('SELECT reminder_id, state FROM reminders'),
    keys: source.all('SELECT source_key, sequence FROM trigger_keys'),
    records: source.all('SELECT sequence, kind FROM records ORDER BY sequence'),
    moves: source.get('SELECT count(*) AS count FROM reminder_moves'),
    cursors: source.get('SELECT count(*) AS count FROM trigger_sources'),
  }).toStrictEqual({
    head: { recordedAtMs: Date.parse('2027-01-02T09:00:00.000Z') },
    reminders: [{ reminder_id: '00000000-0000-4000-8000-000000000001', state: 'fired' }],
    keys: [
      {
        source_key:
          'schedule\nreminder:00000000-0000-4000-8000-000000000001|2027-01-02T09:00:00.000Z',
        sequence: 2,
      },
    ],
    records: [
      { sequence: 1, kind: 'reminder.set' },
      { sequence: 2, kind: 'trigger.fired' },
    ],
    moves: { count: 1 },
    cursors: { count: 2 },
  });
});
