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
const sendingTool = z.object({ tool: z.string(), kinds: names });

// Why a task can't be given what a call asks for, each with what would do.
export const SETTING_REFUSALS = [
  unknownToolsRefusal,
  overLimitRefusal,
  limitsDamagedRefusal,
  z.object({
    kind: z.literal('unknown-model'),
    models: z.array(namedModel),
  }),
  z.object({ kind: z.literal('unknown-skills'), unknown: names, skills: names }),
  z.object({ kind: z.literal('unknown-accounts'), unknown: names, accounts: names }),
  z.object({ kind: z.literal('own-notes-need-a-trigger') }),
  z.object({ kind: z.literal('unknown-uses'), unknown: names }),

  // One yes answers for a task that starts later, so it has to say what it will use, and where its
  // sending tools go.
  z.object({ kind: z.literal('tools-not-named'), tools: names }),
  z.object({
    kind: z.literal('places-not-named'),
    tools: z.array(sendingTool),
  }),
] as const;

const settingRefusal = z.discriminatedUnion('kind', SETTING_REFUSALS);

export type SettingRefusal = z.infer<typeof settingRefusal>;

export const LIMITS_DAMAGED: z.infer<typeof limitsDamagedRefusal> = {
  kind: 'limits-damaged',
  sentence:
    "nixie can't read the limits that were set for tasks, so it starts none past them unseen. Set the limits again first.",
};
