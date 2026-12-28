import type { SubjectRef } from '@heynixie/kernel';
import type { TimerReferences } from '../types.ts';

// The subjects whose holds apply to this timer.
export function buildTimerReferences(subjects: readonly SubjectRef[] | undefined): TimerReferences {
  return (subjects ?? []).map((subject) => ({
    role: 'serves',
    target: { type: subject.type, id: subject.id },
  }));
}
