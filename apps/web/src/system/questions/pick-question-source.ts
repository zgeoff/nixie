import type { SubjectRef, WebModule } from '../modules/types.ts';
import { THREAD_SUBJECT_TYPE } from '../subjects/constants.ts';
import { pickSubjectNamer } from '../subjects/pick-subject-namer.ts';
import type { Question } from './types.ts';

// What a question came from, such as a task: the first subject of its cause that a page names, or the
// first one when none does. A thread comes after any other, because it says less than what it works
// for. null for a question with no cause.
export function pickQuestionSource(
  modules: readonly WebModule<string>[],
  question: Question,
): SubjectRef | null {
  const named = question.cause.filter(
    (subject: SubjectRef) => pickSubjectNamer(modules, subject) !== null,
  );

  const worked = named.find((subject) => subject.type !== THREAD_SUBJECT_TYPE);

  return worked ?? named[0] ?? question.cause[0] ?? null;
}
