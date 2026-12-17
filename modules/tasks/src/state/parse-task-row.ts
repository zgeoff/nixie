import type { SqlRow } from '@heynixie/core';
import { isOneOf } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { TaskRow } from '../types.ts';

const STATES = ['running', 'idle', 'done', 'failed', 'interrupted', 'stopped'] as const;

export function parseTaskRow(row: SqlRow): TaskRow {
  const taskID = row['task_id'];
  const jobID = row['job_id'];
  const startedEventID = row['started_event_id'];
  const nameDigest = row['name_digest'];
  const briefDigest = row['brief_digest'];
  const state = row['state'];
  const tools = row['tools'];
  const runEventID = row['run_event_id'];
  const runAtMs = row['run_at_ms'];
  const replyEventID = row['reply_event_id'];
  const createdAtMs = row['created_at_ms'];
  const endedAtMs = row['ended_at_ms'];
  const cleaned = row['cleaned'];
  const hop = row['hop'];
  const readMessageID = row['read_message_id'];

  invariant(typeof taskID === 'string', 'tasks_items.task_id is TEXT');
  invariant(jobID === null || typeof jobID === 'string', 'tasks_items.job_id is TEXT');
  invariant(typeof startedEventID === 'string', 'tasks_items.started_event_id is TEXT');
  invariant(typeof nameDigest === 'string', 'tasks_items.name_digest is TEXT');
  invariant(typeof briefDigest === 'string', 'tasks_items.brief_digest is TEXT');
  invariant(typeof state === 'string' && isOneOf(state, STATES), 'tasks_items.state is a state');
  invariant(typeof tools === 'string', 'tasks_items.tools is TEXT');
  invariant(typeof runEventID === 'string', 'tasks_items.run_event_id is TEXT');
  invariant(typeof runAtMs === 'number', 'tasks_items.run_at_ms is INTEGER');
  invariant(replyEventID === null || typeof replyEventID === 'string', 'reply_event_id is TEXT');
  invariant(typeof createdAtMs === 'number', 'tasks_items.created_at_ms is INTEGER');
  invariant(endedAtMs === null || typeof endedAtMs === 'number', 'ended_at_ms is INTEGER');
  invariant(typeof cleaned === 'number', 'tasks_items.cleaned is INTEGER');
  invariant(typeof hop === 'number', 'tasks_items.hop is INTEGER');
  invariant(readMessageID === null || typeof readMessageID === 'string', 'read_message_id is TEXT');

  return {
    task_id: taskID,
    job_id: jobID,
    started_event_id: startedEventID,
    name_digest: nameDigest,
    brief_digest: briefDigest,
    state,
    tools,
    run_event_id: runEventID,
    run_at_ms: runAtMs,
    reply_event_id: replyEventID,
    created_at_ms: createdAtMs,
    ended_at_ms: endedAtMs,
    cleaned,
    hop,
    read_message_id: readMessageID,
  };
}
