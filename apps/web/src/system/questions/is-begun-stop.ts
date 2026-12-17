import { isMatching } from 'ts-pattern';
import type { AnsweredResult } from './types.ts';

// A stop that nixie can't confirm came before the action began may have run part of it, so the
// web never offers to run it again.
export function isBegunStop(result: AnsweredResult): boolean {
  return result.kind === 'stopped' && !isMatching({ hasBegun: false }, result);
}
