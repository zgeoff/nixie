import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';
import type { TimerRow } from '../types.ts';

// Only a bug or a damaged store gives a row of another shape.
export function parseTimerRow(row: SqlRow): TimerRow {
  const key = row['key'];
  const topic = row['topic'];
  const setEventID = row['set_event_id'];
  const dueAtMs = row['due_at_ms'];
  const nextTryAtMs = row['next_try_at_ms'];
  const attempts = row['attempts'];
  const payload = row['payload'];
  const state = row['state'];

  invariant(typeof key === 'string', 'a timer row has no text key');
  invariant(typeof topic === 'string', `timer ${key} has no text topic`);
  invariant(typeof setEventID === 'string', `timer ${key} has no text set_event_id`);
  invariant(typeof dueAtMs === 'number', `timer ${key} has no number due_at_ms`);
  invariant(typeof nextTryAtMs === 'number', `timer ${key} has no number next_try_at_ms`);
  invariant(typeof attempts === 'number', `timer ${key} has no number attempts`);

  invariant(
    typeof payload === 'string' || payload === null,
    `timer ${key} has a payload that is not text`,
  );

  invariant(state === 'pending' || state === 'fired', `timer ${key} has an unknown state`);

  return { key, topic, setEventID, dueAtMs, nextTryAtMs, attempts, payload, state };
}
