import { use } from 'react';
import { useActors } from '../actors/use-actors.ts';
import { CatchUpContext } from '../live/catch-up-context.ts';
import { collectWatchedSubjectTypes } from '../modules/collect-watched-subject-types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { formatSubject } from '../subjects/format-subject.ts';
import { useSubjectNameReads } from '../subjects/use-subject-name-reads.ts';
import { collectCardSubjects } from './collect-card-subjects.ts';
import type { Question } from './types.ts';
import { useCardOffers } from './use-card-offers.ts';

// How many cards from the top have every name, and how each offer stands, loaded or failed. A name that
// comes late can wrap onto another line, and a warning adds one, which moves the buttons of its own card
// and of each card below it.
export function useSettledCardCount(questions: readonly Question[]): number {
  const actors = useActors();
  const modules = useWebModules();
  const late = use(CatchUpContext).late;
  const cards = questions.map((question) => collectCardSubjects(question));

  const subjects = new Map(cards.flat().map((subject) => [formatSubject(subject), subject]));

  const names = useSubjectNameReads([...subjects.values()]);
  const offers = useCardOffers(questions);

  const pending = new Set(
    [...subjects.keys()].filter((_, index) => names[index]?.isSettled !== true),
  );

  if (!actors.isSettled || late === 'all' || late.includes('kernel.actors')) {
    return 0;
  }

  const refreshing = new Set(
    late.flatMap((operation) => collectWatchedSubjectTypes(modules, operation)),
  );

  const firstPending = cards.findIndex(
    (card, index) =>
      offers[index]?.isSettled === false ||
      card.some((subject) => refreshing.has(subject.type) || pending.has(formatSubject(subject))),
  );

  return firstPending === -1 ? cards.length : firstPending;
}
