import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ApproveRoutine } from './approve-routine.tsx';
import { isPutOff } from './is-put-off.ts';
import type { PageAnswer, TrackedQuestion } from './pick-question-cards.ts';
import { pickQuestionCards } from './pick-question-cards.ts';
import { pickQuestionGroup } from './pick-question-group.ts';
import { pickRoutineCards } from './pick-routine-cards.ts';
import { QuestionCard } from './question-card.tsx';
import { sortQuestions } from './sort-questions.ts';
import type { Question } from './types.ts';
import { usePutOffClock } from './use-put-off-clock.ts';
import { useSettledCardCount } from './use-settled-card-count.ts';

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

interface PageTrackedQuestion extends TrackedQuestion {
  // when the page last read the list before this answer ended
  readonly listReadAtMs: number;
}

// The heading's row keeps room for the button, which comes and goes, so no card moves under your
// finger.
const top = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  justifyContent: 'space-between',
  minHeight: '9',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const muted = css({ color: 'textMuted' });

export function QuestionsPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const modules = useWebModules();
  const isCatchingUp = useCatchingUp('kernel.questions');
  const query = buildOperationQuery(nixie, 'kernel.questions', { state: 'open' });
  const questions = useQuery(query);

  // The list of an earlier visit can hold a question that ended since, or its old words, so the page
  // waits for a read of its own.
  const readAtMs = questions.dataUpdatedAt;
  const [openedReadAtMs] = useState(readAtMs);
  const isRead = questions.isFetchedAfterMount && readAtMs !== openedReadAtMs;

  // Each question this page showed keeps its card and its place, with how it ended, until the owner
  // leaves.
  const [seen, setSeen] = useState<readonly Question[]>([]);
  const [tracked, setTracked] = useState<readonly PageTrackedQuestion[]>([]);
  const [busyIDs, setBusyIDs] = useState<ReadonlySet<string>>(new Set());
  const [answeringIDs, setAnsweringIDs] = useState<ReadonlySet<string>>(new Set());
  const waiting = isRead ? (questions.data ?? []) : [];
  const nowMs = usePutOffClock(waiting);
  const open = sortQuestions(waiting, (question) => pickQuestionGroup(modules, question), nowMs);
  const cards = pickQuestionCards(open, seen, tracked, nowMs);
  const routine = pickRoutineCards(cards, busyIDs, nowMs);
  const shown = cards.map((card) => card.question);
  const settledCount = useSettledCardCount(shown);

  if (shown.some((question, index) => question !== seen[index])) {
    setSeen(shown);
  }

  const onSettled = (question: Question, answer: PageAnswer): void => {
    const listReadAtMs = queryClient.getQueryState(query.queryKey)?.dataUpdatedAt ?? 0;

    setTracked((current) => [...current, { question, answer, listReadAtMs }]);
  };

  const onBusy = (question: Question, isBusy: boolean): void => {
    setBusyIDs(
      (current) =>
        new Set([
          ...[...current].filter((questionID) => questionID !== question.id),
          ...(isBusy ? [question.id] : []),
        ]),
    );
  };

  // Only a read after the answer says whether nixie drew the question again, or changed it back.
  const isListOlderThanAnswer = (question: Question): boolean =>
    tracked.findLast((entry) => entry.question.id === question.id)?.listReadAtMs === readAtMs;

  return (
    <main className={page}>
      <div className={top}>
        <h1 className={heading}>Approvals</h1>
        {routine.length > 1 || answeringIDs.size > 0 ? (
          <ApproveRoutine
            isDisabled={isCatchingUp || settledCount < cards.length}
            onAnswering={(questionsAnswered) => {
              setAnsweringIDs(new Set(questionsAnswered.map((question) => question.id)));
            }}
            onSettled={onSettled}
            questions={routine}
          />
        ) : null}
      </div>
      {!isRead && !questions.isError ? <p className={muted}>Loading what waits for you…</p> : null}
      {questions.isError ? (
        <p role="alert">
          What waits for you did not load. {describeRequestError(questions.error)}{' '}
          <button
            onClick={() => {
              void questions.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {isRead && questions.isSuccess && cards.length === 0 ? (
        <p className={muted}>Nothing waits for your approval.</p>
      ) : null}
      {cards.map((card, index) => (
        <QuestionCard
          areNamesSettled={index < settledCount}
          isBeingAnswered={answeringIDs.has(card.question.id)}
          isPutOff={isPutOff(card.question, nowMs)}
          isRedrawDue={card.isRedrawDue === true && isListOlderThanAnswer(card.question)}
          key={card.question.id}
          onBusy={onBusy}
          onSettled={onSettled}
          outcome={card.outcome}
          question={card.question}
        />
      ))}
    </main>
  );
}
