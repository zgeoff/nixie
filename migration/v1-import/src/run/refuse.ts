import type { Refusal } from '../extension/types.ts';
import type { Refused } from './types.ts';

export function refuse(refusals: readonly Refusal[]): Refused {
  const [first] = refusals;

  if (first === undefined) {
    throw new Error('a refusal needs at least one reason');
  }

  return { kind: 'refused', code: first.code, detail: first.detail, refusals };
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
