import type { SubjectRef } from '@heynixie/kernel';

// What the cards for one subject's rules share, so writing the rules of one closes the others. A feature
// closes cards by subjects of its own alone, so the ID holds the other subject whole.
export function toOfferSubject(subject: SubjectRef) {
  return { type: 'rules.rule', id: `${subject.type}/${subject.id}` } as const;
}
