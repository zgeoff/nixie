import type { SubjectRef } from '../modules/types.ts';
import type { Question } from './types.ts';

// Every subject a card names above its buttons: what the action came from, and the rules that asked.
export function collectCardSubjects(question: Question): readonly SubjectRef[] {
  const credits = question.reason.kind === 'ruling' ? question.reason.reason.credits : [];

  return [...question.cause, ...credits.map((credit) => credit.item)];
}
