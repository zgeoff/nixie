import type { AnsweredResult } from './types.ts';

// Whether the result is of something that nixie sends, whose end can still change.
export function hasSend(result: AnsweredResult | null): boolean {
  return result?.kind === 'sending' || result?.kind === 'sent';
}
