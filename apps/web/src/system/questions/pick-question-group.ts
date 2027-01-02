import type { WebModule } from '../modules/types.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { pickQuestionSource } from './pick-question-source.ts';
import type { Question } from './types.ts';

// A name for what a question came from, which the questions of one thread share.
export function pickQuestionGroup(
  modules: readonly WebModule<string>[],
  question: Question,
): string {
  const source = pickQuestionSource(modules, question);

  return source === null ? '' : formatSubject(source);
}
