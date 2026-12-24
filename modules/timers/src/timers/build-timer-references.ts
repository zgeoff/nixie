import type { SubjectRef } from '@heynixie/kernel';
import type { TimerReferences } from '../types.ts';

// The references each event of one timer carries: a copy of each subject the timer serves.
export function buildTimerReferences(copies: readonly SubjectRef[] | undefined): TimerReferences {
  return (copies ?? []).map((subject) => ({
    role: 'copies',
    target: { type: subject.type, id: subject.id },
  }));
}
