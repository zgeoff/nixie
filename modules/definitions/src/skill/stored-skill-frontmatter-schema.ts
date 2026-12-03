import { z } from 'zod';

// A row stored before skills could cover tools holds no coveredTools.
export const storedSkillFrontmatterSchema = z.object({
  name: z.string(),
  description: z.string(),
  license: z.string().nullable(),
  compatibility: z.string().nullable(),
  allowedTools: z.string().nullable(),
  metadata: z.record(z.string(), z.string()),
  coveredTools: z.string().array().exactOptional(),
});
