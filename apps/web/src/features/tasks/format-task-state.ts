import type { OutputOf } from '@heynixie/contract';
import { match } from 'ts-pattern';

type TaskState = OutputOf<'tasks.list'>['tasks'][number]['state'];

export function formatTaskState(state: TaskState): string {
  return match(state)
    .with('running', () => 'at work')
    .with('idle', () => 'waiting for its next scheduled run')
    .with('limited', () => 'paused at its limit until you raise it')
    .with('done', () => 'done')
    .with('failed', () => 'failed')
    .with('interrupted', () => 'interrupted')
    .with('stopped', () => 'stopped')
    .exhaustive();
}

// A task that still runs, waits for its schedule or waits at its limit can be stopped.
export function isStoppable(state: TaskState): boolean {
  return state === 'running' || state === 'idle' || state === 'limited';
}
