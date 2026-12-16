import type { SqlRow } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { JobRow } from '../types.ts';

const STATES = ['scheduled', 'unscheduled', 'spent'] as const;

export function parseJobRow(row: SqlRow): JobRow {
  const jobID = row['job_id'];
  const scheduledEventID = row['scheduled_event_id'];
  const tools = row['tools'];
  const trigger = row['trigger'];
  const state = row['state'];
  const afterMs = row['after_ms'];
  const nextFireAtMs = row['next_fire_at_ms'];
  const armedKey = row['armed_key'];
  const fires = row['fires'];
  const skips = row['skips'];
  const taskID = row['task_id'];
  const queuedSlotMs = row['queued_slot_ms'];
  const createdAtMs = row['created_at_ms'];

  invariant(typeof jobID === 'string', 'tasks_jobs.job_id is TEXT');
  invariant(typeof scheduledEventID === 'string', 'tasks_jobs.scheduled_event_id is TEXT');
  invariant(typeof tools === 'string' && typeof trigger === 'string', 'tools and trigger are TEXT');
  invariant(typeof state === 'string' && isOneOf(state, STATES), 'tasks_jobs.state is a state');
  invariant(typeof afterMs === 'number', 'tasks_jobs.after_ms is INTEGER');

  invariant(
    nextFireAtMs === null || typeof nextFireAtMs === 'number',
    'next_fire_at_ms is INTEGER',
  );

  invariant(armedKey === null || typeof armedKey === 'string', 'tasks_jobs.armed_key is TEXT');
  invariant(typeof fires === 'number' && typeof skips === 'number', 'fires and skips are INTEGER');
  invariant(typeof taskID === 'string', 'tasks_jobs.task_id is TEXT');
  invariant(queuedSlotMs === null || typeof queuedSlotMs === 'number', 'queued_slot_ms is INTEGER');
  invariant(typeof createdAtMs === 'number', 'tasks_jobs.created_at_ms is INTEGER');

  return {
    job_id: jobID,
    scheduled_event_id: scheduledEventID,
    tools,
    trigger,
    state,
    after_ms: afterMs,
    next_fire_at_ms: nextFireAtMs,
    armed_key: armedKey,
    fires,
    skips,
    task_id: taskID,
    queued_slot_ms: queuedSlotMs,
    created_at_ms: createdAtMs,
  };
}
