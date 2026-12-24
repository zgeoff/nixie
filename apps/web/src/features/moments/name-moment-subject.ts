import { toSettledResult } from '@zgeoff/std';
import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { pickRefusalKind } from './pick-refusal-kind.ts';

// A moment that a question or an activity row names, by its title.
export async function nameMomentSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  const found = await toSettledResult(read('moments.read', { momentID: subject.id }));

  if (found.status === 'fulfilled') {
    return `the moment “${found.value.title}”`;
  }

  if (pickRefusalKind(found.reason) === null) {
    throw found.reason;
  }

  return null;
}
