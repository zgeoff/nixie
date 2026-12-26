import type { InputOf } from '@heynixie/contract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { CardPart } from './pick-card-part.ts';
import { pickCardParts } from './pick-card-parts.ts';
import type { PageAnswer, QuestionCardView, TrackedQuestion } from './pick-question-cards.ts';
import { pickQuestionCards } from './pick-question-cards.ts';
import { pickQuestionGroup } from './pick-question-group.ts';
import { sortQuestions } from './sort-questions.ts';
import type { Question } from './types.ts';
import { usePutOffClock } from './use-put-off-clock.ts';
import { useSettledCardCount } from './use-settled-card-count.ts';

export interface PageCard extends QuestionCardView {
  readonly part: CardPart;

  // whether each name on this card and the cards above it has loaded or failed
  readonly areNamesSettled: boolean;

  // whether nixie refused the drawing on this card, and the page still waits for the new one
  readonly isRedrawAwaited: boolean;
}

export interface QuestionCards {
  // every card this page showed, in the order it shows them
  readonly cards: readonly PageCard[];

  // whether the page read the questions itself since it opened
  readonly isRead: boolean;
  readonly error: Error | null;
  readonly readAgain: () => void;
  readonly nowMs: number;

  // the cards you write on, or whose answer is on its way
  readonly busyIDs: ReadonlySet<string>;
  readonly onSettled: (question: Question, answer: PageAnswer) => void;
  readonly onBusy: (question: Question, isBusy: boolean) => void;
}

interface PageTrackedQuestion extends TrackedQuestion {
  // when the page last read the list before this answer ended
  readonly listReadAtMs: number;
}

const PARTS: readonly CardPart[] = ['tap', 'unknown', 'always', 'routine', 'later'];

// The cards of one page, or of the pop-up, which shows only some. Each question keeps its card, with how
// it ended, until you leave, or until the pop-up stops showing it. The pop-up is asked about a question
// with whether you answered it here.
export function useQuestionCards(
  input: InputOf<'kernel.questions'>,
  isShownHere?: (question: Question, isAnswered: boolean) => boolean,
): QuestionCards {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const query = buildOperationQuery(nixie, 'kernel.questions', input);
  const questions = useQuery(query);

  // The list of an earlier visit can hold a question that ended since, or its old words, so the page
  // waits for a read of its own.
  const readAtMs = questions.dataUpdatedAt;
  const [openedReadAtMs] = useState(readAtMs);
  const isRead = questions.isFetchedAfterMount && readAtMs !== openedReadAtMs;
  const [seen, setSeen] = useState<readonly Question[]>([]);
  const [heldParts, setHeldParts] = useState<ReadonlyMap<string, CardPart>>(new Map());
  const [tracked, setTracked] = useState<readonly PageTrackedQuestion[]>([]);
  const [busyIDs, setBusyIDs] = useState<ReadonlySet<string>>(new Set());
  const read = isRead ? (questions.data ?? []) : [];

  const waiting = read.filter(
    (question) => question.state.kind === 'open' && isShownHere?.(question, false) !== false,
  );

  const nowMs = usePutOffClock(waiting);
  const open = sortQuestions(waiting, (question) => pickQuestionGroup(modules, question), nowMs);

  const seenHere = seen.filter((question) => {
    const isAnswered = tracked.some((entry) => entry.question.id === question.id);

    return isShownHere?.(question, isAnswered) !== false;
  });

  const views = pickQuestionCards(open, seenHere, tracked, nowMs);
  const parts = pickCardParts(views, { open, held: heldParts, busyIDs, nowMs });

  const shown = PARTS.flatMap((part) =>
    views.filter((view) => parts.get(view.question.id) === part).map((view) => ({ view, part })),
  );

  const settledCount = useSettledCardCount(shown.map((card) => card.view.question));

  if (views.length !== seen.length || views.some((view, index) => view.question !== seen[index])) {
    setSeen(views.map((view) => view.question));
  }

  if ([...parts].some(([id, part]) => heldParts.get(id) !== part)) {
    setHeldParts(parts);
  }

  // Only a read after the answer says whether nixie drew the question again, or changed it back.
  const isListOlderThanAnswer = (question: Question): boolean =>
    tracked.findLast((entry) => entry.question.id === question.id)?.listReadAtMs === readAtMs;

  return {
    cards: shown.map((card, index) =>
      buildPageCard(card.view, {
        part: card.part,
        areNamesSettled: index < settledCount,
        isRedrawAwaited:
          card.view.isRedrawDue === true && isListOlderThanAnswer(card.view.question),
      }),
    ),
    isRead,
    error: questions.error,
    readAgain: () => {
      void questions.refetch();
    },
    nowMs,
    busyIDs,
    onSettled: (question, answer) => {
      const listReadAtMs = queryClient.getQueryState(query.queryKey)?.dataUpdatedAt ?? 0;

      setTracked((current) => [...current, { question, answer, listReadAtMs }]);
    },
    onBusy: (question, isBusy) => {
      setBusyIDs(
        (current) =>
          new Set([
            ...[...current].filter((questionID) => questionID !== question.id),
            ...(isBusy ? [question.id] : []),
          ]),
      );
    },
  };
}

function buildPageCard(
  view: QuestionCardView,
  place: Omit<PageCard, keyof QuestionCardView>,
): PageCard {
  return { ...view, ...place };
}
