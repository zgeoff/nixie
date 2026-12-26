import type { WaitBreak } from '@heynixie/threads';
import { match } from 'ts-pattern';

// What is wrong with a task's wait and what becomes of it, after a colon.
export function renderWaitBreak(reason: WaitBreak): string {
  return match(reason)
    .with(
      'forgotten',
      () =>
        'something it depended on was forgotten. This trigger can no longer start the task. Set a new trigger or stop the task.',
    )
    .with(
      'match',
      () =>
        'what it waits for no longer fits. It goes on by itself once that fits again. To start it sooner, set it again.',
    )
    .with(
      'source-gone',
      () =>
        'nothing offers what it waits for any more. It goes on by itself once something does. To start it sooner, set it again.',
    )
    .with(
      'refused',
      () =>
        'nixie could not give it what came last. It still waits if more can come. If nothing more can, set it again, or end it.',
    )
    .with(
      'missed',
      () => 'its last time came while the task might not hear it. Set it again, or end it.',
    )
    .exhaustive();
}
