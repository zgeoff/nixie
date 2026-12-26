import { toSettledResult } from '@zgeoff/std';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';

// A moment that a question or an activity row names, by its title.
export async function nameMomentSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  const found = await toSettledResult(read('moments.read', { momentID: subject.id }));

  if (found.status === 'fulfilled') {
    return `the moment “${found.value.title}”`;
  }

  if (readRefusalKind(found.reason) === null) {
    throw found.reason;
  }

  return null;
}
