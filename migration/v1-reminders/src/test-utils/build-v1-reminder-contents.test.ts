import { expect, onTestFinished, test } from 'bun:test';
import { createV1TestSource } from '@heynixie/v1-import/test-utils';
import type { V1ReminderSource } from '../types.ts';
import { buildV1ReminderContents } from './build-v1-reminder-contents.ts';
import { buildV1ReminderSource } from './build-v1-reminder-source.ts';

function setupTest() {
  const opened: { close: () => void }[] = [];

  onTestFinished(() => {
    for (const source of opened) {
      source.close();
    }
  });

  return {
    openSource: (data: V1ReminderSource) => {
      const created = createV1TestSource(buildV1ReminderContents(data));

      opened.push(created);

      return created.source;
    },
  };
}

test('it builds reminder rows that read back through a v1 source', () => {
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

  const source = ctx.openSource(data);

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
