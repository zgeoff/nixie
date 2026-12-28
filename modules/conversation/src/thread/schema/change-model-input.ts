import { z } from 'zod';
import { modelSettingSchema } from './model-setting-schema.ts';

export const changeModelInput = z.object({
  threadID: z.string().optional().describe('Leave it out to change your own model here.'),
  agentID: z.string().optional().describe('Leave it out to change your own model here.'),
  model: modelSettingSchema,
});

export type ChangeModelInput = z.infer<typeof changeModelInput>;
