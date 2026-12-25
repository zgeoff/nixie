import type { SubjectRef, WebModule } from '../modules/types.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { pickSubjectNamer } from '../subjects/pick-subject-namer.ts';
import type { Question } from './types.ts';

// What a question came from, such as a task: the first subject of its cause that a page names, or the
// first one when none does.
export function pickQuestionGroup(
  modules: readonly WebModule<string>[],
  question: Question,
): string {
  const named = question.cause.find(
    (subject: SubjectRef) => pickSubjectNamer(modules, subject) !== null,
  );

  const subject = named ?? question.cause[0];

  return subject === undefined ? '' : formatSubject(subject);
}
