import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { collectPopupCards } from './collect-popup-cards.ts';
import { pickAskingThreadID } from './pick-asking-thread-id.ts';
import { QuestionCard } from './question-card.tsx';
import { useDismissedCards } from './use-dismissed-cards.ts';
import { useQuestionCards } from './use-question-cards.ts';

// A card can come to the front under a press meant for what was there, so its buttons wait this long.
const PRESS_AFTER_MS = 700;

export interface ThreadQuestionsProps {
  readonly threadID: string;
}

// It grows downwards from the top, so what opens on a card never moves a button you are about to press.
const popup = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'lg',
  borderWidth: '1px',
  boxShadow: 'lg',
  insetInlineEnd: '4',
  maxHeight: 'min(75dvh, calc(100dvh - token(sizes.appBar) - token(spacing.6)))',
  maxWidth: 'md',
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  position: 'fixed',
  top: 'calc(token(sizes.appBar) + token(spacing.3))',
  width: 'calc(100% - token(spacing.8))',
  zIndex: '5',
});

const bar = css({
  alignItems: 'center',
  display: 'flex',
  gap: '3',
  justifyContent: 'space-between',
  padding: '2',
  paddingInlineStart: '4',
});

// Turns off every button of a card at once, the undo of one that ended too.
const held = css({ minWidth: '0' });

// The cards that came from a thread, one at a time over the page that shows it. Every card stays on the
// page, so what you typed in one stays while another is in front. The one in front stays there while it
// waits, so a newer one never lands under your finger.
export function ThreadQuestions(props: ThreadQuestionsProps): ReactNode {
  const page = useQuestionCards(
    { state: 'open' },
    (question) => pickAskingThreadID(question) === props.threadID,
  );

  const dismissed = useDismissedCards();
  const [frontID, setFrontID] = useState<string | null>(null);
  const cards = collectPopupCards(page.cards, dismissed.ids, page.nowMs);
  const kept = cards.find((card) => card.question.id === frontID && card.outcome === null);
  const front = kept ?? cards[0];
  const shownID = front?.question.id ?? null;
  const nixie = useNixieClient();
  const [isPressable, setPressable] = useState(false);

  if (shownID !== frontID) {
    setFrontID(shownID);
    setPressable(false);
  }

  useEffect(
    () =>
      shownID === null
        ? undefined
        : nixie.startTimer(() => {
            setPressable(true);
          }, PRESS_AFTER_MS),
    [nixie, shownID],
  );

  if (front === undefined) {
    return null;
  }

  const othersCount = cards.filter((card) => card !== front && card.outcome === null).length;

  return (
    <aside aria-label="Approval" className={popup}>
      <div className={bar}>
        <Link className={pageStyles.link} to="/approvals">
          {othersCount === 0 ? 'Approvals' : `Approvals (${String(othersCount)} more)`}
        </Link>
        <button
          className={pageStyles.button}
          disabled={!isPressable}
          onClick={() => {
            dismissed.dismiss(front.question.id);
          }}
          type="button"
        >
          Dismiss
        </button>
      </div>
      {cards.map((card) => (
        <fieldset
          className={held}
          disabled={!isPressable}
          hidden={card !== front}
          key={card.question.id}
        >
          <QuestionCard
            areNamesSettled={card.areNamesSettled}
            isRedrawDue={card.isRedrawAwaited}
            onBusy={page.onBusy}
            onSettled={page.onSettled}
            outcome={card.outcome}
            question={card.question}
          />
        </fieldset>
      ))}
    </aside>
  );
}
