import { expect, test } from 'bun:test';
import { buildV1RepeatSource } from './build-v1-repeat-source.ts';

test('it writes a record of the set, each fire and the snooze of a repeating reminder', () => {
  const source = buildV1RepeatSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000001',
      shortID: 'rp1',
      name: 'Ferns',
      note: 'Water the ferns',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
      setAtMs: Date.parse('2026-12-10T00:00:00.000Z'),
      firedAt: ['2026-12-10T09:00:01.000Z'],
      after: '2026-12-10T09:00:00.000Z',
      hold: { slot: '2026-12-11T09:00:00.000Z', until: '2026-12-11T12:00:00.000Z' },
    },
  ]);

  expect({
    kinds: source.records.map((record) => record.kind),
    keys: source.sourceKeys,
    updated: source.reminders.map((row) => row.updated_sequence),
  }).toStrictEqual({
    kinds: ['reminder.set', 'trigger.fired', 'trigger.deferred'],
    keys: [
      {
        source_key: 'schedule\nreminder:00000000-0000-4000-8000-000000000001|2026-12-10T09:00',
        sequence: 2,
      },
    ],
    updated: [2],
  });
});
