import { match } from 'ts-pattern';
import { z } from 'zod';

// finished: the start that was asked is over, and the task itself may go on. reported: the same, with a
// report that stays with the task. forgotten: its name is gone too.
export const endedAs = z.enum([
  'finished',
  'reported',
  'done',
  'failed',
  'stopped',
  'ended',
  'skipped',
  'forgotten',
]);

export type EndedAs = z.infer<typeof endedAs>;

// How a task whose words don't come along ended. finished is what its reader calls an end of its own.
export function renderEndedAs(state: EndedAs, finished: string): string {
  return match(state)
    .with('finished', 'done', () => finished)
    .with('reported', () => 'finished, and its report stays on its own page')
    .with('failed', () => 'failed')
    .with('stopped', () => 'was stopped')
    .with('ended', () => 'ended itself')
    .with('skipped', () => 'missed its only time')
    .with('forgotten', () => 'was removed')
    .exhaustive();
}
