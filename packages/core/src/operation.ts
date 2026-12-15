import type { z } from 'zod';
import type { Operation } from './types.ts';

// Declares one operation; the schemas give the handler and the client their types.
export function operation<I extends z.ZodType, O extends z.ZodType>(
  definition: Operation<I, O>,
): Operation<I, O> {
  return definition;
}
