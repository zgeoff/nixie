import type { InputOf } from '@heynixie/contract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { CardPart } from './pick-card-part.ts';
import type { PageAnswer, QuestionCardView, TrackedQuestion } from './pick-question-cards.ts';
import { pickQuestionCards } from './pick-question-cards.ts';
import { pickQuestionGroup } from './pick-question-group.ts';
import type { CardPlace } from './place-cards.ts';
import { placeCards } from './place-cards.ts';
import { sortQuestions } from './sort-questions.ts';
import type { Question } from './types.ts';
import { usePutOffClock } from './use-put-off-clock.ts';
import { useSettledCardCount } from './use-settled-card-count.ts';

export interface PageCard extends QuestionCardView {
  readonly part: CardPart;

  // the part it stood in first, which keeps a line for it once it came back
  readonly origin: CardPlace['origin'];

  // where the card stands among all that this page showed, in the order it first showed them
  readonly place: number;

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

const PARTS: readonly CardPart[] = ['unknown', 'always', 'routine', 'later'];

// The cards of one page, or of the pop-up. Each question keeps its card and its place, with how it
// ended, until you leave.
export function useQuestionCards(input: InputOf<'kernel.questions'>): QuestionCards {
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
  const [placed, setPlaced] = useState<ReadonlyMap<string, CardPlace>>(new Map());
  const [isOpened, setOpened] = useState(false);
  const [tracked, setTracked] = useState<readonly PageTrackedQuestion[]>([]);
  const [busyIDs, setBusyIDs] = useState<ReadonlySet<string>>(new Set());
  const read = isRead ? (questions.data ?? []) : [];
  const waiting = read.filter((question) => question.state.kind === 'open');
  const nowMs = usePutOffClock(waiting);
  const open = sortQuestions(waiting, (question) => pickQuestionGroup(modules, question), nowMs);
  const views = pickQuestionCards(open, seen, tracked, nowMs);
  const places = placeCards(views, { placed, isOpening: !isOpened, busyIDs, nowMs });

  const byID = new Map(views.map((view) => [view.question.id, view]));

  // The cards that came or came back stand last, in the order they came.
  const arrived = [...places].filter(([, place]) => place.part === 'new' || place.part === 'back');

  const shown = [
    ...PARTS.flatMap((part) => views.filter((view) => places.get(view.question.id)?.part === part)),
    ...arrived.flatMap(([id]) => byID.get(id) ?? []),
  ];

  const settledCount = useSettledCardCount(shown.map((view) => view.question));

  if (views.some((view, index) => view.question !== seen[index])) {
    setSeen(views.map((view) => view.question));
  }

  if ([...places].some(([id, place]) => !isSamePlace(placed.get(id), place))) {
    setPlaced(places);
  }

  // From its first read on, a card that comes is new, also on a page that opened with none.
  if (isRead && !isOpened) {
    setOpened(true);
  }

  // Only a read after the answer says whether nixie drew the question again, or changed it back.
  const isListOlderThanAnswer = (question: Question): boolean =>
    tracked.findLast((entry) => entry.question.id === question.id)?.listReadAtMs === readAtMs;

  return {
    cards: shown.map((view, index) =>
      buildPageCard(view, {
        part: places.get(view.question.id)?.part ?? 'new',
        origin: places.get(view.question.id)?.origin ?? 'new',
        place: views.indexOf(view),
        areNamesSettled: index < settledCount,
        isRedrawAwaited: view.isRedrawDue === true && isListOlderThanAnswer(view.question),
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

function isSamePlace(held: CardPlace | undefined, place: CardPlace): boolean {
  return held?.part === place.part && held.isAway === place.isAway;
}

function buildPageCard(
  view: QuestionCardView,
  place: Pick<PageCard, 'part' | 'origin' | 'place' | 'areNamesSettled' | 'isRedrawAwaited'>,
): PageCard {
  return { ...view, ...place };
}
