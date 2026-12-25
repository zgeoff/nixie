import type { SubjectRef } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';

// The task that acts, which its cause names before the tasks above it. undefined when no task does.
export function findTaskID(cause: readonly SubjectRef[]): string | undefined {
  return cause.find((subject) => subject.type === TASK_SUBJECT_TYPE)?.id;
}
