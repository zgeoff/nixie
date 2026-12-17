import type { Question } from './types.ts';

// Whether approving would change anything. An operation marks a description it drew for an action
// that can no longer act, such as a forget of a note that moved on.
export function canApproveQuestion(question: Pick<Question, 'description'>): boolean {
  return (
    question.description.kind === 'failed' ||
    question.description.value.approvingChangesNothing !== true
  );
}
