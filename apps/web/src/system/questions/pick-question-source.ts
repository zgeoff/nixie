import type { SubjectRef, WebModule } from '../modules/types.ts';
import { pickSubjectNamer } from '../subjects/pick-subject-namer.ts';
import type { Question } from './types.ts';

// What a question came from, such as a task: the first subject of its cause that a page names, or the
// first one when none does. null for a question with no cause.
export function pickQuestionSource(
  modules: readonly WebModule<string>[],
  question: Question,
): SubjectRef | null {
  const named = question.cause.find(
    (subject: SubjectRef) => pickSubjectNamer(modules, subject) !== null,
  );

  return named ?? question.cause[0] ?? null;
}
