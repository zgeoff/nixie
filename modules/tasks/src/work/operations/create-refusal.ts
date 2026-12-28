import { field } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { describeSettingRefusal } from '../definition/describe-setting-refusal.ts';
import { SETTING_REFUSALS } from '../definition/setting-refusal.ts';

export const nameTakenRefusal = z.object({
  kind: z.literal('name-taken'),
  taskID: field.id('tasks.task'),
  sentence: z.string(),
});

const alreadyOpenRefusal = z.object({
  kind: z.literal('already-open'),
  taskID: field.id('tasks.task'),
  sentence: z.string(),
});

// What the task would wait for doesn't fit, or stopped fitting while a card waited.
export const waitRefusal = z.object({ kind: z.literal('wait-refused'), sentence: z.string() });
const names = z.array(z.string());

// What a task was to be given that the work which asks lacks itself.
export const widerRefusal = z.object({
  kind: z.literal('wider-than-starter'),
  actions: names,
  places: names,
  skills: names,
  accounts: names,
  context: z.array(z.enum(['persona', 'memory'])),

  // The skills it could give, beside one that it lacks.
  heldSkills: names,
});

export const createRefusal = z.discriminatedUnion('kind', [
  ...SETTING_REFUSALS,

  // Work gives a task nothing that it lacks itself, and a task sets no schedule.
  widerRefusal,
  z.object({ kind: z.literal('starts-now-only') }),
  nameTakenRefusal,
  alreadyOpenRefusal,
  waitRefusal,
]);

// The sentence that the user reads on a page.
export function describeCreateRefusal(refusal: z.infer<typeof createRefusal>): string {
  return match(refusal)
    .with({ kind: 'already-open' }, () => 'This task was already there, so nothing was created.')
    .with({ kind: 'wider-than-starter' }, describeWider)
    .with(
      { kind: 'starts-now-only' },
      () =>
        'A task starts another one now, so leave when out. Only the conversation sets a schedule.',
    )
    .with({ kind: 'name-taken' }, { kind: 'wait-refused' }, (one) => one.sentence)
    .otherwise((one) => describeSettingRefusal(one));
}

export function describeWider(refusal: z.infer<typeof widerRefusal>): string {
  const lacks = [
    ...refusal.actions,
    ...refusal.places,
    ...refusal.skills,
    ...refusal.accounts,
    ...refusal.context,
  ];

  const canGive =
    refusal.heldSkills.length === 0
      ? ''
      : ` The skills it can give are: ${refusal.heldSkills.join(', ')}.`;

  return `Work gives a task only what it has itself, and it has no ${lacks.join(', ')}.${canGive}`;
}
