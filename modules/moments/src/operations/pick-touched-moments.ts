import type { SubjectRef } from '@heynixie/kernel';
import { MOMENT_TYPE } from '../constants.ts';

export function pickTouchedMoments(
  _output: unknown,
  touched: readonly SubjectRef[],
): readonly SubjectRef[] {
  return touched.filter((subject) => subject.type === MOMENT_TYPE);
}
