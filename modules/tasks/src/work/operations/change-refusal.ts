import { match } from 'ts-pattern';
import { z } from 'zod';
import { describeSettingRefusal } from '../definition/describe-setting-refusal.ts';
import { SETTING_REFUSALS } from '../definition/setting-refusal.ts';
import { waitRefusal } from './create-refusal.ts';

export const endedRefusal = z.object({
  kind: z.literal('ended'),
  state: z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']),
});

export const notFoundRefusal = z.object({ kind: z.literal('not-found') });

// Its words were forgotten or damaged, so nothing is left to change or to bring back.
export const versionForgottenRefusal = z.object({ kind: z.literal('version-forgotten') });

export const changeRefusal = z.discriminatedUnion('kind', [
  ...SETTING_REFUSALS,
  waitRefusal,
  notFoundRefusal,
  endedRefusal,
  versionForgottenRefusal,
  z.object({ kind: z.literal('nothing-to-change') }),

  // A task that starts fresh each time, doesn't work now and would have no trigger.
  z.object({ kind: z.literal('would-never-start') }),
]);

// The sentence that the user reads on a page.
export function describeChangeRefusal(refusal: z.infer<typeof changeRefusal>): string {
  return match(refusal)
    .with({ kind: 'wait-refused' }, (one) => one.sentence)
    .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
    .with({ kind: 'ended' }, () => 'The task has already ended.')
    .with({ kind: 'version-forgotten' }, () => 'The words of the task are gone.')
    .with({ kind: 'nothing-to-change' }, () => 'The task already is as you ask.')
    .with(
      { kind: 'would-never-start' },
      () => 'Without its trigger, nothing would start this task again. To end it, stop it.',
    )
    .otherwise((one) => describeSettingRefusal(one));
}
