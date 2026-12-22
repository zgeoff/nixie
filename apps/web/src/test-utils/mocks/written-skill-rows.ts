import { Collection } from '@msw/data';
import { z } from 'zod';

const fileChangeSchema = z.object({
  path: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});

// A skill nixie wrote under a rule, with the files it changed from the definitions repo's version.
export const writtenSkillRows = new Collection({
  schema: z.object({
    approvalID: z.string(),
    name: z.string(),
    isInForce: z.boolean().default(true),
    isInRepo: z.boolean().default(true),
    files: z.array(fileChangeSchema).default([]),
  }),
});
