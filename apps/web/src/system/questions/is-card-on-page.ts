import type { Question } from './types.ts';

const LIST_PATH = '/approvals';

// Whether the page at a path shows the card of a question itself: the list of all of them, or the page
// of this one.
export function isCardOnPage(question: Pick<Question, 'id' | 'shortID'>, path: string): boolean {
  return [
    LIST_PATH,
    `${LIST_PATH}/${question.id}`,
    `${LIST_PATH}/${String(question.shortID)}`,
  ].includes(path);
}
