import { expect, test } from 'bun:test';
import { pickTaskStatus } from './pick-task-status.ts';

test.each([
  { state: 'open', isPaused: true, isAtLimit: true, isRunning: true, status: 'paused' },
  { state: 'open', isPaused: false, isAtLimit: true, isRunning: true, status: 'limited' },
  { state: 'open', isPaused: false, isAtLimit: false, isRunning: true, status: 'running' },
  { state: 'open', isPaused: false, isAtLimit: false, isRunning: false, status: 'waiting' },
  { state: 'done', isPaused: true, isAtLimit: false, isRunning: false, status: 'done' },
] as const)('it shows $status for a task that is $state', (row) => {
  const { state, status, ...facts } = row;

  expect(pickTaskStatus(state, facts)).toBe(status);
});
