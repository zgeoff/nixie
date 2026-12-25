import { expect, test } from 'bun:test';
import { pickTaskStatus } from './pick-task-status.ts';

test.each([
  { state: 'open', isPaused: true, isRunning: true, status: 'paused' },
  { state: 'open', isPaused: false, isRunning: true, status: 'running' },
  { state: 'open', isPaused: false, isRunning: false, status: 'waiting' },
  { state: 'done', isPaused: true, isRunning: false, status: 'done' },
] as const)(
  'it reads a task that is $state, paused $isPaused and running $isRunning as $status',
  (row) => {
    const status = pickTaskStatus(row.state, { isPaused: row.isPaused, isRunning: row.isRunning });

    expect(status).toBe(row.status);
  },
);
