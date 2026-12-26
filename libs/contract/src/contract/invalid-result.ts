import { z } from 'zod';

const pathStep = z.union([z.string(), z.number()]);
const issueSchema = z.object({ path: z.array(pathStep).readonly(), message: z.string() });

// Input that the operation can't take, with what to change.
export const invalidResult = z.object({
  kind: z.literal('invalid'),
  issues: z.array(issueSchema).readonly(),
});
