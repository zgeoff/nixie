import { use, useEffect, useState } from 'react';
import { PopupThreadsContext } from './popup-threads-context.ts';

// Pops up the cards of these questions while the page that calls this is shown. A question stays
// after the caller stops naming it, which an answer makes it do, so its card can say what became of
// it.
export function usePopupQuestions(questionIDs: readonly string[]): void {
  const threads = use(PopupThreadsContext);
  const showQuestions = threads.showQuestions;
  const [held, setHeld] = useState<readonly string[]>([]);
  const added = questionIDs.filter((questionID) => !held.includes(questionID));

  if (added.length > 0) {
    setHeld([...held, ...new Set(added)]);
  }

  useEffect(() => showQuestions(held), [showQuestions, held]);
}
