import { z } from 'zod';
import type { ExpectedDifference } from '../types.ts';

const nonEmptySchema = z.string().min(1);
const stepSchema = z.string().regex(/^\d+[a-z]$/u);

const decisionReasonSchema = z.strictObject({
  kind: z.literal('decision'),
  decision: nonEmptySchema,
});

const stepReasonSchema = z.strictObject({ kind: z.literal('step'), step: stepSchema });
const featureReasonSchema = z.strictObject({ kind: z.literal('feature'), feature: nonEmptySchema });
const choiceReasonSchema = z.strictObject({ kind: z.literal('choice'), choice: nonEmptySchema });

const reasonSchema = z.discriminatedUnion('kind', [
  decisionReasonSchema,
  stepReasonSchema,
  featureReasonSchema,
  choiceReasonSchema,
]);

const partSchema = z.strictObject({
  side: z.enum(['v1', 'v2']),
  thread: nonEmptySchema,
  part: nonEmptySchema,
  digest: z.string().regex(/^[\da-f]{12}$/u),
  steps: z.array(z.int().positive()).min(1),
});

const differenceSchema = z.strictObject({
  what: nonEmptySchema,
  why: reasonSchema,
  parts: z.array(partSchema).min(1),
});

const listSchema = z.strictObject({
  doneSteps: z.array(stepSchema),
  differences: z.array(differenceSchema),
});

export interface ExpectedDifferences {
  // the steps of the build that are done, so an entry that one of them removes fails the comparison
  readonly doneSteps: readonly string[];
  readonly differences: readonly ExpectedDifference[];
}

// Reads the list of the differences between v1 and v2 that the comparison accepts.
export function parseExpectedDifferences(text: string): ExpectedDifferences {
  return listSchema.parse(JSON.parse(text));
}
