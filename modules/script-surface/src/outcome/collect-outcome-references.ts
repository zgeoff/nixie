import type { SubjectRef } from '@heynixie/kernel';
import type { HeardCall } from '../types.ts';

interface OutcomeReference {
  readonly role: 'quotes';
  readonly target: SubjectRef;
}

export function collectOutcomeReferences(
  calls: readonly Pick<HeardCall, 'actionID'>[],
): readonly OutcomeReference[] {
  const references = calls.flatMap((call): readonly OutcomeReference[] =>
    call.actionID === null
      ? []
      : [{ role: 'quotes' as const, target: { type: 'kernel.action', id: call.actionID } }],
  );

  const byTarget = new Map(
    references.map((reference) => [
      `${reference.role} ${reference.target.type} ${reference.target.id}`,
      reference,
    ]),
  );

  return [...byTarget.values()];
}
