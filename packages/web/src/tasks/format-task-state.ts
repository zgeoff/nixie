import type { ContractOutputs } from '@heynixie/contract';
import { match } from 'ts-pattern';

type TaskState = ContractOutputs['tasks']['list']['tasks'][number]['state'];

export function formatTaskState(state: TaskState): string {
  return match(state)
    .with('running', () => 'at work')
    .with('idle', () => 'waiting for its next scheduled run')
    .with('done', () => 'done')
    .with('failed', () => 'failed')
    .with('interrupted', () => 'interrupted')
    .with('stopped', () => 'stopped')
    .exhaustive();
}

// A task that still runs, or waits for its schedule, can be stopped.
export function isStoppable(state: TaskState): boolean {
  return state === 'running' || state === 'idle';
}
