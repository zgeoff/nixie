import { z } from 'zod';
import { PERMISSIONS } from '../constants.ts';
import type { Permissions } from '../types.ts';

export const permissionsSchema: z.ZodType<Permissions> = z.record(
  z.enum(PERMISSIONS),
  z.enum(['granted', 'left-out', 'api-off']),
);
