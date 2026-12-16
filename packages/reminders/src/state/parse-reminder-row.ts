import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { ReminderRow, ReminderState } from '../types.ts';

// The table's own constraints guarantee each column's type, so a row that fails here is a bug.
export function parseReminderRow(row: SqlRow): ReminderRow {
  const state = row['state'];

  invariant(
    typeof state === 'string' && isState(state),
    'reminders_items.state holds an unknown state',
  );

  return {
    reminder_id: getText(row, 'reminder_id'),
    occurrence_id: getText(row, 'occurrence_id'),
    owner_id: getText(row, 'owner_id'),
    set_event_id: getText(row, 'set_event_id'),
    due_at_ms: getNumber(row, 'due_at_ms'),
    state,
    attempts: getNumber(row, 'attempts'),
    last_reason_event_id: findText(row, 'last_reason_event_id'),
    receipt_event_id: findText(row, 'receipt_event_id'),
    created_at_ms: getNumber(row, 'created_at_ms'),
    settled_at_ms: findNumber(row, 'settled_at_ms'),
  };
}

const STATES: readonly string[] = [
  'scheduled',
  'waiting',
  'failing',
  'delivered',
  'cancelled',
] satisfies ReminderState[];

function isState(value: string): value is ReminderState {
  return STATES.includes(value);
}

function getText(row: SqlRow, column: string): string {
  const value = row[column];

  invariant(typeof value === 'string', `reminders_items.${column} must be text`);

  return value;
}

function getNumber(row: SqlRow, column: string): number {
  const value = row[column];

  invariant(typeof value === 'number', `reminders_items.${column} must be a number`);

  return value;
}

function findText(row: SqlRow, column: string): string | null {
  const value = row[column];

  invariant(
    value === null || typeof value === 'string',
    `reminders_items.${column} must be text or null`,
  );

  return value;
}

function findNumber(row: SqlRow, column: string): number | null {
  const value = row[column];

  invariant(
    value === null || typeof value === 'number',
    `reminders_items.${column} must be a number or null`,
  );

  return value;
}
