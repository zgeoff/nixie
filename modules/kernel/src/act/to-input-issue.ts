import { match } from 'ts-pattern';
import type { z } from 'zod';
import type { Issue } from '../types.ts';

// One issue the schema library found, with the facts a surface needs to word it and none of the
// keys or values the call sent: an unknown key's issue lists the keys, and that list stays behind.
export function toInputIssue(issue: z.core.$ZodIssue): Issue {
  const base = {
    path: issue.path.filter((key) => typeof key !== 'symbol'),
    message: issue.message,
    code: issue.code,
  };

  return match(issue)
    .returnType<Issue>()
    .with({ code: 'invalid_type' }, (found) => ({ ...base, expected: found.expected }))
    .with({ code: 'too_small' }, (found) => ({
      ...base,
      origin: found.origin,
      minimum: Number(found.minimum),
      ...(found.inclusive === undefined ? {} : { inclusive: found.inclusive }),
    }))
    .with({ code: 'too_big' }, (found) => ({
      ...base,
      origin: found.origin,
      maximum: Number(found.maximum),
      ...(found.inclusive === undefined ? {} : { inclusive: found.inclusive }),
    }))
    .with({ code: 'invalid_format' }, (found) => ({ ...base, format: found.format }))
    .with({ code: 'not_multiple_of' }, (found) => ({ ...base, divisor: Number(found.divisor) }))
    .with({ code: 'invalid_union' }, (found) => ({
      ...base,
      branches: found.errors.map((branch) => branch.map((inner) => toInputIssue(inner))),
    }))
    .otherwise(() => base);
}
