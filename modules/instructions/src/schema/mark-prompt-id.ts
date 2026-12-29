import type { ZodString } from 'zod';
import type { ThreadPromptPorts } from '../types.ts';

export function markPromptID(
  schema: ZodString,
  subject: ThreadPromptPorts['subjects']['agent'] | undefined,
): ZodString {
  return subject === undefined
    ? schema
    : schema.meta({ ...schema.meta(), field: 'id', subjectType: subject });
}
