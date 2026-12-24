import { Link, useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { useWebModules } from '../modules/use-web-modules.ts';
import { QuestionCard } from '../questions/question-card.tsx';
import { useQuestionCards } from '../questions/use-question-cards.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildDismissKey, pickPopupCard } from './pick-popup-card.ts';
import { useDismissedCards } from './use-dismissed-cards.ts';

// A card that waits for you, above every page but the ones that show the cards.
export function QuestionPopup(): ReactNode {
  const modules = useWebModules();
  const path = useLocation({ select: (location) => location.pathname });
  const ownsHome = modules.some((module) => module.nav?.some((entry) => entry.to === '/') === true);
  const isCardPage = path === '/approvals' || path.startsWith('/approvals/');

  return isCardPage || (path === '/' && !ownsHome) ? null : <WaitingCard />;
}

// A new card can come up under a press meant for what was there, so its buttons wait this long.
const PRESS_AFTER_MS = 700;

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

function WaitingCard(): ReactNode {
  const nixie = useNixieClient();
  const page = useQuestionCards({ state: 'open' });
  const dismissed = useDismissedCards();
  const [frontID, setFrontID] = useState<string | null>(null);
  const [pressableID, setPressableID] = useState<string | null>(null);

  const picked = pickPopupCard({
    cards: page.cards,
    frontID,
    dismissed: dismissed.keys,
    busyIDs: page.busyIDs,
    nowMs: page.nowMs,
  });

  const front = picked.front;
  const shownID = front?.question.id ?? null;

  if (shownID !== frontID) {
    setFrontID(shownID);
  }

  useEffect(
    () =>
      nixie.startTimer(() => {
        setPressableID(shownID);
      }, PRESS_AFTER_MS),
    [nixie, shownID],
  );

  if (front === null) {
    return null;
  }

  const others = picked.othersCount;
  const next = others === 0 ? 'Close' : 'Next';

  return (
    <aside aria-label="Waits for you" className={popup}>
      <div className={bar}>
        <Link className={pageStyles.link} to="/approvals">
          {others === 0
            ? 'Approvals'
            : `Approvals (${String(others)} more ${others === 1 ? 'action' : 'actions'})`}
        </Link>
        <button
          className={pageStyles.button}
          disabled={pressableID !== front.question.id}
          onClick={() => {
            dismissed.dismiss(buildDismissKey(front.question));
          }}
          type="button"
        >
          {front.outcome === null ? 'Dismiss' : next}
        </button>
      </div>
      <QuestionCard
        areNamesSettled={front.areNamesSettled}
        isBeingAnswered={pressableID !== front.question.id}
        isRedrawDue={front.isRedrawAwaited}
        key={front.question.id}
        onBusy={page.onBusy}
        onSettled={page.onSettled}
        outcome={front.outcome}
        question={front.question}
      />
    </aside>
  );
}
