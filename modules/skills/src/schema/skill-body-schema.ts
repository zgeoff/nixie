import { z } from 'zod';

// One version of a skill: its name and every file's text by its path inside the skill's folder.
export const skillBodySchema = z.strictObject({
  name: z.string(),
  files: z.record(z.string(), z.string()),
});

export type SkillBody = z.infer<typeof skillBodySchema>;
