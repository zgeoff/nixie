import type { SubjectRef } from '../../core-tier/types.ts';
import type { QuestionRow } from '../types.ts';
import { isCausedBy } from './is-caused-by.ts';

export function isWithdrawnOnStop(
  reason: QuestionRow['reason'],
  cause: readonly SubjectRef[],
  stopped: SubjectRef,
): boolean {
  return reason !== 'unknown-send' && isCausedBy(cause, stopped);
}
