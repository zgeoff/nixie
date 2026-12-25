import { match } from 'ts-pattern';
import { z } from 'zod';

// finished: the start that was asked is over, and the task itself may go on. forgotten: its name is
// gone too.
export const endedAs = z.enum([
  'finished',
  'done',
  'failed',
  'stopped',
  'ended',
  'skipped',
  'forgotten',
]);

export type EndedAs = z.infer<typeof endedAs>;

// How a task that said nothing ended. finished is what its reader calls an end of its own.
export function renderEndedAs(state: EndedAs, finished: string): string {
  return match(state)
    .with('finished', 'done', () => finished)
    .with('failed', () => 'failed')
    .with('stopped', () => 'was stopped')
    .with('ended', () => 'ended itself')
    .with('skipped', () => 'missed its only time')
    .with('forgotten', () => 'was removed')
    .exhaustive();
}
