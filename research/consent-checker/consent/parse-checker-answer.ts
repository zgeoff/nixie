import { z } from 'zod';

export interface CheckerAnswer {
  readonly verdict: 'asserted' | 'not_asserted' | 'unsure';
  readonly reason: string;
  readonly model: string;
  readonly failure: 'unreadable' | null;
}

const checkerOutput = z.strictObject({
  verdict: z.enum(['asserted', 'not_asserted', 'unsure']),
  reason: z.string(),
});

export function parseCheckerAnswer(output: unknown, model: string): CheckerAnswer {
  const parsed = checkerOutput.safeParse(output);

  if (!parsed.success) {
    return { verdict: 'unsure', reason: 'the answer was unreadable', model, failure: 'unreadable' };
  }

  return { verdict: parsed.data.verdict, reason: parsed.data.reason, model, failure: null };
}
