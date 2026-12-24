import { expect, test } from 'bun:test';
import { collectReminderPlan } from '../plan/collect-reminder-plan.ts';
import { buildV1ReminderSource } from '../test-utils/build-v1-reminder-source.ts';
import { collectReminderAccounts } from './collect-reminder-accounts.ts';

test('it accounts for every reminder row of each claimed table, and leaves task triggers and their keys to the tasks importer', () => {
  const base = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000001',
      shortID: 'aa1',
      name: 'Water the ferns',
      note: '',
      at: '2027-01-02T09:00:00.000Z',
      setAtMs: Date.parse('2026-12-16T00:00:00.000Z'),
      after: 'nothing',
    },
    {
      reminderID: '00000000-0000-4000-8000-000000000002',
      shortID: 'aa2',
      name: 'Stretch',
      note: '',
      at: '2026-12-16T06:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'fired',
      firedAt: '2026-12-16T06:00:04.000Z',
    },
    {
      reminderID: '00000000-0000-4000-8000-000000000003',
      shortID: 'aa3',
      name: 'Call the vet',
      note: '',
      at: '2026-12-16T07:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'skipped',
      firedAt: '2026-12-16T07:00:02.000Z',
    },
    {
      reminderID: '00000000-0000-4000-8000-000000000004',
      shortID: 'aa4',
      name: 'Book the hall',
      note: '',
      at: '2026-12-20T09:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'cancelled',
    },
  ]);

  const source = {
    ...base,
    versions: [
      ...base.versions,
      { reminder_hash: 'an-earlier-version', name: 'Water the fern', note: '', trigger: '{}' },
    ],
    definitions: [
      ...base.definitions,
      {
        definition_id: 'nightly-sweep',
        source_id: 'schedule',
        definition_hash: 'h2',
        target: 'task',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
      {
        definition_id: 'old-digest',
        source_id: 'schedule',
        definition_hash: null,
        target: 'task',
        trigger: '{}',
        after: 0,
        hold_slot: null,
        hold_until: null,
      },
    ],
    sourceKeys: [
      ...base.sourceKeys,
      { source_key: 'mail\nmsg-1', sequence: 90 },
      { source_key: 'schedule\nold-digest|2026-01-01T09:00', sequence: 91 },
    ],
    sourcesCount: 2,
  };

  expect(
    collectReminderAccounts(source, collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })),
  ).toStrictEqual({
    reminders: { kind: 'rows', imported: 4, skipped: 0, pending: 0, unrepresentable: 0 },
    reminder_versions: { kind: 'rows', imported: 4, skipped: 1, pending: 0, unrepresentable: 0 },
    reminder_moves: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
    trigger_definitions: { kind: 'rows', imported: 0, skipped: 4, pending: 0, unrepresentable: 0 },
    trigger_keys: { kind: 'rows', imported: 0, skipped: 3, pending: 0, unrepresentable: 0 },
    trigger_sources: { kind: 'rows', imported: 0, skipped: 2, pending: 0, unrepresentable: 0 },
  });
});

test('it counts a left-out reminder and its version as skipped, never as imported', () => {
  const source = buildV1ReminderSource([
    {
      reminderID: '00000000-0000-4000-8000-000000000005',
      shortID: 'aa5',
      name: ' ',
      note: '',
      at: '2026-12-20T09:00:00.000Z',
      setAtMs: Date.parse('2026-12-15T00:00:00.000Z'),
      after: 'cancelled',
    },
  ]);

  expect(
    collectReminderAccounts(source, collectReminderPlan(source, { ownerZone: 'UTC', nowMs: 0 })),
  ).toStrictEqual({
    reminders: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    reminder_versions: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    reminder_moves: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
    trigger_definitions: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
    trigger_keys: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
    trigger_sources: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
  });
});
