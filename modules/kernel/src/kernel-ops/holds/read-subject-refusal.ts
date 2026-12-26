import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelScope, ReadTx } from '../../types.ts';

export interface UnknownSubject {
  readonly code: 'unknown-subject';
  readonly subject: SubjectRef;
}

// Refuses a subject that the log has never held, so a wrong ID never reads as paused or resumed.
export async function readSubjectRefusal(
  tx: Pick<ReadTx<KernelScope>, 'readSubjectState'>,
  subject: SubjectRef,
): Promise<{ readonly kind: 'refused'; readonly refusal: UnknownSubject } | null> {
  const state = await tx.readSubjectState(subject);

  return state === 'unknown'
    ? {
        kind: 'refused',
        refusal: { code: 'unknown-subject', subject: { type: subject.type, id: subject.id } },
      }
    : null;
}

export function describeUnknownSubject(refusal: UnknownSubject): string {
  return `nixie knows no ${refusal.subject.type} ${refusal.subject.id}, so it can't pause or resume it.`;
}
