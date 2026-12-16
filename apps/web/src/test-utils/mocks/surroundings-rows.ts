import { Collection } from '@msw/data';
import { z } from 'zod';

export const surroundingsRows = new Collection({
  schema: z.object({ hasCompany: z.boolean(), version: z.int() }),
});
