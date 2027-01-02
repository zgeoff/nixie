import type { SubjectRef } from '@heynixie/kernel';

// Every other inbox names its thread in its cause, so a pause of the thread holds it. The first one
// opened with no cause, under the ID that its thread has too.
export function convertInboxCause(
  feature: string,
  cause: readonly SubjectRef[],
): readonly SubjectRef[] {
  return feature === 'conversation' && cause.length === 0
    ? [{ type: 'conversation.thread', id: 'conversation' }]
    : cause;
}
