import { isNestedTooDeep } from '@heynixie/script-replay';
import type { Next } from '@heynixie/script-replay';
import { z } from 'zod';

// The depth first, because the check of a value as JSON walks it level by level.
const given = z
  .unknown()
  .refine((value) => !isNestedTooDeep(value))
  .pipe(z.json());

const end = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('returned'), value: given }),
  z.object({ kind: z.literal('threw'), reason: z.string() }),
]);

const place = { operation: z.string(), count: z.int().positive() };
const want = z.object({ ...place, input: given });

// What came of a replay, as the program sends it.
export const nextSchema: z.ZodType<Next> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('wants'),
    calls: z.array(want),
    end: end.nullable(),
  }),
  z.object({ kind: z.literal('ended'), end }),
  z.object({ kind: z.literal('stuck') }),
  z.object({ kind: z.literal('changed-path'), ...place }),
  z.object({ kind: z.literal('limit'), limit: z.enum(['time', 'memory', 'result', 'nesting']) }),
  z.object({ kind: z.literal('broke') }),
]);
