import { isRoutineQuestion } from './is-routine-question.ts';
import type { Question } from './types.ts';

// Open questions in the order you read them: those that need you each time, then the routine ones,
// a task's together, then those you put off. Each part runs from the oldest.
export function sortQuestions(
  questions: readonly Question[],
  pickGroup: (question: Question) => string,
): readonly Question[] {
  const oldest = questions.toSorted((first, second) => first.raisedAtMs - second.raisedAtMs);
  const waiting = oldest.filter((question) => question.laterUntilMs === null);
  const routine = waiting.filter((question) => isRoutineQuestion(question));

  return [
    ...waiting.filter((question) => !isRoutineQuestion(question)),
    ...Map.groupBy(routine, pickGroup).values(),
    ...oldest.filter((question) => question.laterUntilMs !== null),
  ].flat();
}
