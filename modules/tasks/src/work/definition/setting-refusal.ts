import { z } from 'zod';
import { unknownToolsRefusal } from '../../operations/refuse-unknown-tools.ts';

const names = z.array(z.string());

export const overLimitRefusal = z.object({
  kind: z.literal('over-limit'),
  limit: z.enum(['turns', 'dollars']),
  max: z.number(),
});

export const limitsDamagedRefusal = z.object({
  kind: z.literal('limits-damaged'),
  sentence: z.string(),
});

const namedModel = z.object({ name: z.string(), about: z.string() });

// Why a task can't be given what a call asks for, each with what would do.
export const SETTING_REFUSALS = [
  unknownToolsRefusal,

  // The list names a tool of the memory for a task that has none.
  z.object({ kind: z.literal('memory-tools'), tools: names, sentence: z.string() }),

  // The list names the tool that reads skills, which comes with the skills.
  z.object({ kind: z.literal('skill-tools'), tools: names, sentence: z.string() }),
  overLimitRefusal,
  limitsDamagedRefusal,
  z.object({
    kind: z.literal('unknown-model'),
    models: z.array(namedModel),
  }),
  z.object({ kind: z.literal('unknown-skills'), unknown: names, skills: names }),
  z.object({ kind: z.literal('unknown-accounts'), unknown: names, accounts: names }),
  z.object({ kind: z.literal('own-notes-need-a-trigger') }),
] as const;

const settingRefusal = z.discriminatedUnion('kind', SETTING_REFUSALS);

export type SettingRefusal = z.infer<typeof settingRefusal>;

export const LIMITS_DAMAGED: z.infer<typeof limitsDamagedRefusal> = {
  kind: 'limits-damaged',
  sentence:
    "nixie can't read the limits that were set for tasks, so it starts none past them unseen. Set the limits again first.",
};
