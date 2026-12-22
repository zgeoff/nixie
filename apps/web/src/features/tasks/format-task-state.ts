import type { OutputOf } from '@heynixie/contract';
import { match } from 'ts-pattern';

type TaskState = OutputOf<'tasks.list'>['tasks'][number]['state'];

export function formatTaskState(state: TaskState): string {
  return match(state)
    .with('running', () => 'at work')
    .with('waiting', () => 'waiting')
    .with('paused', () => 'paused')
    .with('limited', () => 'paused at its limit until you raise it')
    .with('done', () => 'done')
    .with('failed', () => 'failed')
    .with('stopped', () => 'stopped')
    .with('ended', () => 'ended by itself')
    .with('skipped', () => 'skipped its only time')
    .exhaustive();
}

// A task that has not ended can be stopped.
export function isStoppable(state: TaskState): boolean {
  return ['running', 'waiting', 'paused', 'limited'].includes(state);
}
