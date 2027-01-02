import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { Disclosure } from '../design/disclosure/disclosure.tsx';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { IdleAnswer } from './approve-routine.tsx';
import { ApproveRoutine } from './approve-routine.tsx';
import { isPutOff } from './is-put-off.ts';
import { isSettledAnswer } from './is-settled-answer.ts';
import type { CardPart } from './pick-card-part.ts';
import { pickDrawingVersion } from './pick-drawing-version.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import { pickRoutineCards } from './pick-routine-cards.ts';
import { QuestionCard } from './question-card.tsx';
import { RoutineGroups } from './routine-groups.tsx';
import type { Question } from './types.ts';
import type { PageCard } from './use-question-cards.ts';
import { useQuestionCards } from './use-question-cards.ts';

const count = css({
  backgroundColor: 'bright.pink',
  color: 'text.onBright',
  textStyle: 'chip',
  borderRadius: 'chip',
  paddingBlock: '1',
  paddingInline: '2.5',
});

const parted = css({ display: 'flex', flexDirection: 'column', gap: '3' });
const idleList = css({ fontSize: 'sm' });

// Everything that waits for you: what needs your passkey to go on, what nixie can't tell the outcome of,
// what always asks, what is routine under its task, and what you put off. Each card is one line that
// opens, but for the first two parts.
export function QuestionsPage(): ReactNode {
  const isCatchingUp = useCatchingUp('kernel.questions');
  const page = useQuestionCards({ state: 'open' });
  const [answeringIDs, setAnsweringIDs] = useState<ReadonlySet<string>>(new Set());
  const [openIDs, setOpenIDs] = useState<ReadonlySet<string>>(new Set());

  // the cards you opened again after they ended, which each fold as they end
  const [openEndedIDs, setOpenEndedIDs] = useState<ReadonlySet<string>>(new Set());
  const [idle, setIdle] = useState<readonly IdleAnswer[]>([]);
  const [selectionKeys, setSelectionKeys] = useState<ReadonlySet<string>>(new Set());
  const cards = page.cards;

  const pickPart = (part: CardPart): readonly PageCard[] =>
    cards.filter((card) => card.part === part);

  const waitingCount = cards.filter(
    (card) => card.outcome === null && !isPutOff(card.question, page.nowMs),
  ).length;

  const routineCards = pickPart('routine');
  const waitingRoutineCount = routineCards.filter((card) => card.outcome === null).length;
  const routine = pickRoutineCards(routineCards, page.busyIDs, page.nowMs);

  const routineIDs = new Set(routine.map((question) => question.id));

  const selected = routine.filter((question) => selectionKeys.has(toSelectionKey(question)));

  const selectedIDs = new Set(selected.map((question) => question.id));

  // Drop a selection when the drawing changes or the card leaves the group, even temporarily.
  if (selected.length !== selectionKeys.size) {
    setSelectionKeys(new Set(selected.map((question) => toSelectionKey(question))));
  }

  const onSettled = (question: Question, answer: PageAnswer): void => {
    page.onSettled(question, answer);

    if (answer.kind === 'answered' && isSettledAnswer(answer.answer)) {
      setOpenIDs((current) => toggle(current, question.id, false));
      setSelectionKeys((current) => toggle(current, toSelectionKey(question), false));
    }
  };

  const renderCard = (card: PageCard): ReactNode => {
    const id = card.question.id;

    // A card that left the list while you write on it, or while your answer is on its way, stays open.
    const isEnded = card.outcome !== null && !page.busyIDs.has(id);
    const isOpen = (isEnded ? openEndedIDs : openIDs).has(id);

    const selection = {
      isSelected: selectedIDs.has(id) && routineIDs.has(id),
      isDisabled: answeringIDs.has(id) || !routineIDs.has(id),
      onSelect: (isSelected: boolean) => {
        setSelectionKeys((current) => toggle(current, toSelectionKey(card.question), isSelected));
      },
    };

    const isSelectable =
      card.part === 'routine' &&
      card.outcome === null &&
      (waitingRoutineCount > 1 || selectedIDs.has(id));

    const fold = {
      isOpen,
      onToggle: () => {
        (isEnded ? setOpenEndedIDs : setOpenIDs)((current) => toggle(current, id, !isOpen));
      },
      ...(isSelectable ? { selection } : {}),
    };

    return (
      <QuestionCard
        areNamesSettled={card.areNamesSettled}
        isBeingAnswered={answeringIDs.has(id)}
        isPutOff={isPutOff(card.question, page.nowMs)}
        isRedrawDue={card.isRedrawAwaited}
        key={id}
        onBusy={page.onBusy}
        onSettled={onSettled}
        outcome={card.outcome}
        question={card.question}
        {...((card.part === 'tap' || card.part === 'unknown') && !isEnded ? {} : { fold })}
      />
    );
  };

  const later = pickPart('later');

  const laterCount = later.filter(
    (card) =>
      card.outcome === null ||
      (card.outcome.kind === 'answered' && card.outcome.choice === 'later'),
  ).length;

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Approvals</h1>
        {waitingCount === 0 ? null : (
          <span className={count} aria-live="polite">
            {waitingCount} waiting
          </span>
        )}
      </div>
      {!page.isRead && page.error === null ? (
        <p className={pageStyles.muted} aria-live="polite">
          Loading what waits for you…
        </p>
      ) : null}
      {page.error === null ? null : (
        <p role="alert">
          What waits for you did not load. {describeRequestError(page.error)}{' '}
          <Pressable kind="plain" size="small" label="Load it again" onClick={page.readAgain} />
        </p>
      )}
      {page.isRead && page.error === null && cards.length === 0 ? (
        <p className={pageStyles.muted}>Nothing waits for your approval.</p>
      ) : null}
      <CardsPart cards={pickPart('tap')} renderCard={renderCard} title="Waiting for a tap" />
      <CardsPart cards={pickPart('unknown')} renderCard={renderCard} title="Did it happen?" />
      <CardsPart cards={pickPart('always')} renderCard={renderCard} title="Always asks" />
      <RoutineGroups cards={routineCards} renderCard={renderCard}>
        <ApproveRoutine
          isDisabled={isCatchingUp || cards.some((card) => !card.areNamesSettled)}
          onAnswering={(questions) => {
            if (questions.length > 0) {
              setIdle([]);
            }

            setAnsweringIDs(new Set(questions.map((question) => question.id)));
          }}
          onSettled={(question, answer) => {
            onSettled(question, answer);
            setSelectionKeys((current) => toggle(current, toSelectionKey(question), false));
          }}
          onIdle={(answer) => {
            setIdle((current) => [...current, answer]);
          }}
          questions={routine}
          waitingCount={waitingRoutineCount}
          selected={selected}
          onSelectAll={(all) => {
            setSelectionKeys(new Set(all.map((question) => toSelectionKey(question))));
          }}
        />
      </RoutineGroups>
      {later.length === 0 ? null : (
        <Disclosure label={`Put off (${String(laterCount)})`} aria-label="Put off">
          <div className={parted}>{later.map((card) => renderCard(card))}</div>
        </Disclosure>
      )}
      {idle.length === 0 ? null : (
        <ul aria-label="Answers that changed nothing" className={idleList} role="status">
          {idle.map((answer) => (
            <li key={answer.questionID}>{answer.text}</li>
          ))}
        </ul>
      )}
    </main>
  );
}

function toSelectionKey(question: Question): string {
  return JSON.stringify([question.id, pickDrawingVersion(question)]);
}

function toggle(ids: ReadonlySet<string>, id: string, isIn: boolean): ReadonlySet<string> {
  const others = [...ids].filter((held) => held !== id);
  const next = isIn ? [...others, id] : others;

  return new Set(next);
}

interface CardsPartProps {
  readonly title: string;
  readonly cards: readonly PageCard[];
  readonly renderCard: (card: PageCard) => ReactNode;
}

function CardsPart(props: CardsPartProps): ReactNode {
  return props.cards.length === 0 ? null : (
    <div aria-label={props.title} className={parted} role="group">
      <h2 className={pageStyles.subheading}>{props.title}</h2>
      {props.cards.map((card) => props.renderCard(card))}
    </div>
  );
}
