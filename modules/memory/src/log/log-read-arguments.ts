import { z } from 'zod';
import { logIncludeNames } from './constants';

export const logReadArguments = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  query: z.string().optional(),
  about: z.string().optional(),
  after: z.string().optional(),
  include: z.array(z.enum(logIncludeNames)).optional(),
  limit: z.int().optional(),
  record: z.string().optional(),
});
