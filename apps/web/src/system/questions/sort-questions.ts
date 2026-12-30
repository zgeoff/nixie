import { collectGroups } from '../utils/collect-groups.ts';
import { sortValues } from '../utils/sort-values.ts';
import { isPutOff } from './is-put-off.ts';
import { pickCardPart } from './pick-card-part.ts';
import type { Question } from './types.ts';

// Open questions in the order you read them: what waits for your passkey, then a send whose outcome is
// unknown, then those that need you each time, then the routine ones, a task's together, then those you
// put off. Each part runs from the oldest.
export function sortQuestions(
  questions: readonly Question[],
  pickGroup: (question: Question) => string,
  nowMs: number,
): readonly Question[] {
  const oldest = sortValues(questions, (first, second) => first.raisedAtMs - second.raisedAtMs);
  const pickPart = (question: Question): string => pickCardPart(question, nowMs);
  const routine = oldest.filter((question) => pickPart(question) === 'routine');

  return [
    ...oldest.filter((question) => pickPart(question) === 'tap'),
    ...oldest.filter((question) => pickPart(question) === 'unknown'),
    ...oldest.filter((question) => pickPart(question) === 'always'),
    ...[...collectGroups(routine, pickGroup).values()].flat(),
    ...oldest.filter((question) => isPutOff(question, nowMs)),
  ];
}
