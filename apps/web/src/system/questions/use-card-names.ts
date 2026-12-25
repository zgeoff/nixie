import { useState } from 'react';
import { formatAsker } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { useHeardErase } from '../live/use-heard-erase.ts';
import { useSubjectNames } from '../subjects/use-subject-names.ts';
import type { Question } from './types.ts';

export interface CardNames {
  readonly asker: string;
  readonly causes: readonly string[];
  readonly credits: readonly string[];
}

interface HeldNames {
  readonly question: Question;
  readonly names: CardNames;
}

// The names a card shows above its buttons. Once they are settled and the buttons are on, they stay
// as they are, because a later read can bring a longer name that moves the buttons. After a forget they
// follow each read, because one of them may be the name of what was forgotten.
export function useCardNames(question: Question, areSettled: boolean): CardNames {
  const actors = useActors();
  const labels = actors.isLoaded ? actors.labels : null;
  const credits = question.reason.kind === 'ruling' ? question.reason.reason.credits : [];

  const names = {
    asker: formatAsker(question.actorID, actors.youID, labels),
    causes: useSubjectNames(question.cause),
    credits: useSubjectNames(credits.map((credit) => credit.item)),
  };

  const [held, setHeld] = useState<HeldNames | null>(null);
  const hasHeardErase = useHeardErase();

  if (!areSettled || hasHeardErase) {
    if (held !== null) {
      setHeld(null);
    }

    return names;
  }

  if (held?.question === question) {
    return held.names;
  }

  setHeld({ question, names });

  return names;
}
