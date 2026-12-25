import { field } from '@heynixie/kernel';
import { z } from 'zod';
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

export const createRefusal = z.discriminatedUnion('kind', [
  ...SETTING_REFUSALS,

  // A task gives another nothing that it lacks itself, and sets no schedule.
  z.object({
    kind: z.literal('wider-than-starter'),
    actions: names,
    places: names,
    skills: names,
    accounts: names,
  }),
  z.object({ kind: z.literal('starts-now-only') }),
  nameTakenRefusal,
  alreadyOpenRefusal,
  waitRefusal,
]);
