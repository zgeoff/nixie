import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { pageStyles } from '../shell/page-styles.ts';
import type { IdleAnswer } from './approve-routine.tsx';
import { ApproveRoutine } from './approve-routine.tsx';
import { isPutOff } from './is-put-off.ts';
import { isSettledAnswer } from './is-settled-answer.ts';
import type { CardPart } from './pick-card-part.ts';
import type { PageAnswer } from './pick-question-cards.ts';
import { pickRoutineCards } from './pick-routine-cards.ts';
import { QuestionCard } from './question-card.tsx';
import { RoutineGroups } from './routine-groups.tsx';
import type { Question } from './types.ts';
import type { PageCard } from './use-question-cards.ts';
import { useQuestionCards } from './use-question-cards.ts';

// The heading's row keeps room for the buttons, which come and go, so no card moves under your finger.
const top = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  justifyContent: 'space-between',
  minHeight: '9',
});

const parted = css({ display: 'flex', flexDirection: 'column', gap: '3' });

// as tall as the line of a closed card
const cameBack = css({
  alignItems: 'center',
  borderRadius: 'lg',
  borderWidth: '1px',
  color: 'textMuted',
  display: 'flex',
  fontSize: 'sm',
  minHeight: '4.875rem',
  paddingInline: '4',
});

const idleList = css({ fontSize: 'sm' });
const summary = css({ cursor: 'pointer', fontSize: 'lg', fontWeight: 'semibold' });

// Everything that waits for you: what nixie can't tell the outcome of, what always asks, what is routine
// under its task, and what you put off. Each card is one line that opens, but for the first part.
export function QuestionsPage(): ReactNode {
  const isCatchingUp = useCatchingUp('kernel.questions');
  const page = useQuestionCards({ state: 'open' });
  const [answeringIDs, setAnsweringIDs] = useState<ReadonlySet<string>>(new Set());
  const [openIDs, setOpenIDs] = useState<ReadonlySet<string>>(new Set());
  const [idle, setIdle] = useState<readonly IdleAnswer[]>([]);
  const [selectedIDs, setSelectedIDs] = useState<ReadonlySet<string>>(new Set());
  const cards = page.cards;

  const pickPart = (part: CardPart): readonly PageCard[] =>
    cards.filter((card) => card.part === part);

  // One press approves only cards that stood here as the page opened, never one that has just come.
  const routineCards = pickPart('routine');
  const routine = pickRoutineCards(routineCards, page.busyIDs, page.nowMs);

  const routineIDs = new Set(routine.map((question) => question.id));

  // Folding the answered card moves up each card below it, so it stays open while one of them is open.
  const onSettled = (question: Question, answer: PageAnswer): void => {
    const at = cards.findIndex((card) => card.question.id === question.id);
    const isLastOpen = !cards.slice(at + 1).some((card) => openIDs.has(card.question.id));

    page.onSettled(question, answer);

    if (answer.kind === 'answered' && isSettledAnswer(answer.answer) && isLastOpen) {
      setOpenIDs((current) => toggle(current, question.id, false));
    }
  };

  const renderCard = (card: PageCard): ReactNode => {
    const id = card.question.id;
    const isOpen = openIDs.has(id);

    const selection = {
      isSelected: selectedIDs.has(id),
      isDisabled: !routineIDs.has(id),
      onSelect: (isSelected: boolean) => {
        setSelectedIDs((current) => toggle(current, id, isSelected));
      },
    };

    const fold = {
      isOpen,
      onToggle: () => {
        setOpenIDs((current) => toggle(current, id, !isOpen));
      },
      ...(card.part === 'routine' && routineCards.length > 1 ? { selection } : {}),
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
        {...(card.part === 'unknown' ? {} : { fold })}
      />
    );
  };

  // a card that came back leaves its place empty here, so the lines below it stay where they are
  const later = cards
    .filter((card) => card.part === 'later' || card.part === 'back')
    .toSorted((one, other) => one.place - other.place);

  const laterCount = pickPart('later').length;

  return (
    <main className={pageStyles.page}>
      <div className={top}>
        <h1 className={pageStyles.heading}>Approvals</h1>
        <ApproveRoutine
          isDisabled={isCatchingUp || cards.some((card) => !card.areNamesSettled)}
          onAnswering={(questions) => {
            if (questions.length > 0) {
              setIdle([]);
            }

            setAnsweringIDs(new Set(questions.map((question) => question.id)));
          }}
          onSettled={(question, answer) => {
            page.onSettled(question, answer);

            setSelectedIDs((current) => toggle(current, question.id, false));
          }}
          onIdle={(answer) => {
            setIdle((current) => [...current, answer]);
          }}
          questions={routine}
          selectedIDs={selectedIDs}
        />
      </div>
      {!page.isRead && page.error === null ? (
        <p className={pageStyles.muted}>Loading what waits for you…</p>
      ) : null}
      {page.error === null ? null : (
        <p role="alert">
          What waits for you did not load. {describeCallError(page.error)}{' '}
          <button className={pageStyles.button} onClick={page.readAgain} type="button">
            Load it again
          </button>
        </p>
      )}
      {page.isRead && page.error === null && cards.length === 0 ? (
        <p className={pageStyles.muted}>Nothing waits for your approval.</p>
      ) : null}
      <CardsPart cards={pickPart('unknown')} renderCard={renderCard} title="Did it happen?" />
      <CardsPart cards={pickPart('always')} renderCard={renderCard} title="Always asks" />
      <RoutineGroups cards={pickPart('routine')} renderCard={renderCard} />
      {later.length === 0 ? null : (
        <details aria-label="Put off">
          <summary className={summary}>Put off ({laterCount})</summary>
          <div className={parted}>
            {later.map((card) =>
              card.part === 'back' ? (
                <p className={cameBack} key={card.question.id}>
                  This came back. It stands at the end of the page.
                </p>
              ) : (
                renderCard(card)
              ),
            )}
          </div>
        </details>
      )}
      <CardsPart
        cards={cards.filter((card) => card.part === 'new' || card.part === 'back')}
        renderCard={renderCard}
        title="New since you opened this page"
      />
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
