import type { SubjectRef } from '@heynixie/kernel';
import type { TimerReferences } from '../types.ts';

// The references each event of one timer carries: a copy of the subject the timer serves, if any.
export function buildTimerReferences(copies: SubjectRef | null | undefined): TimerReferences {
  return copies === null || copies === undefined ? [] : [{ role: 'copies', target: copies }];
}
