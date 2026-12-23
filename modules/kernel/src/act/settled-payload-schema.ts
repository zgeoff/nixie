import { z } from 'zod';
import type { ActionResult } from '../types.ts';

// The payload of a settled action. A routine read keeps no result, and an action whose operation
// keeps its results to itself holds only that.
export const SETTLED_PAYLOAD_SCHEMA = z.union([
  z.object({
    result: z.custom<ActionResult>(
      (value) => typeof value === 'object' && value !== null && 'kind' in value,
    ),
  }),
  z.object({ routine: z.literal(true) }),
  z.object({ kept: z.literal('kind') }),
]);
