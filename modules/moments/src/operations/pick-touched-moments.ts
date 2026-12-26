import type { SubjectRef } from '@heynixie/kernel';
import { MOMENT_TYPE } from '../constants.ts';

// The source of an action that writes words into a moment, so a forget of the moment takes them from
// the action's record too. A moved edge also touches each action it copies, and a forget of one of
// those leaves the move alone.
export function pickTouchedMoments(
  _output: unknown,
  touched: readonly SubjectRef[],
): readonly SubjectRef[] {
  return touched.filter((subject) => subject.type === MOMENT_TYPE);
}
