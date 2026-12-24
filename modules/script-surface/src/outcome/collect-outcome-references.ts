import type { SubjectRef } from '@heynixie/kernel';
import type { HeardCall } from '../types.ts';

interface OutcomeReference {
  readonly role: 'quotes' | 'copies';
  readonly target: SubjectRef;
}

// What the outcome of a script goes with: a forget of any of them erases it.
export function collectOutcomeReferences(
  calls: readonly Pick<HeardCall, 'actionID' | 'sources'>[],
): readonly OutcomeReference[] {
  const references = calls.flatMap((call): readonly OutcomeReference[] => [
    ...(call.actionID === null
      ? []
      : [{ role: 'quotes' as const, target: { type: 'kernel.action', id: call.actionID } }]),
    ...call.sources.map((target) => ({ role: 'copies' as const, target })),
  ]);

  const byTarget = new Map(
    references.map((reference) => [
      `${reference.role} ${reference.target.type} ${reference.target.id}`,
      reference,
    ]),
  );

  return [...byTarget.values()];
}
