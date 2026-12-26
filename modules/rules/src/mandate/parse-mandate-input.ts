import type { OwnAction } from '@heynixie/kernel';
import { z } from 'zod';
import { mandateInputSchema } from './constants.ts';

// Drops a field of the proposal that it doesn't know. A rule in it stays strict, because the field may
// have narrowed the rule.
const storedMandateInput = z.object(mandateInputSchema.shape);

type StoredMandateInput = z.output<typeof storedMandateInput>;

// What the proposal asked for, or null once a forget erased it.
export function parseMandateInput(input: OwnAction['input']): StoredMandateInput | null {
  if (input.kind !== 'present') {
    return null;
  }

  const parsed = storedMandateInput.safeParse(input.value);

  return parsed.success ? parsed.data : null;
}
