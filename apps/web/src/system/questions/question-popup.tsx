import { Pressable } from '@heynixie/design-system';
import { css, cva } from '@heynixie/design-system/css';
import { useLocation } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { use, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PressLink } from '../links/press-link.ts';
import type { WebModule } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { collectPopupCards } from './collect-popup-cards.ts';
import { isCardOnPage } from './is-card-on-page.ts';
import { pickAskingThreadID } from './pick-asking-thread-id.ts';
import { PopupThreadsContext } from './popup-threads-context.ts';
import { QuestionCard } from './question-card.tsx';
import type { Question } from './types.ts';
import { useDismissedCards } from './use-dismissed-cards.ts';
import { useQuestionCards } from './use-question-cards.ts';

// A card can come to the front under a press meant for what was there, so its buttons wait this long.
const PRESS_AFTER_MS = 700;

export interface QuestionPopupProps {
  // whether the page fills the window, with no bar above it
  readonly isFullWindow?: boolean;
}

// It takes no room of its own. It stands below the notices, and below the bar once those scroll away, so
// the pop-up never covers what a notice offers, such as a call's Hang up.
const anchor = cva({
  base: { height: '0', position: 'sticky', zIndex: '5' },
  variants: { isFullWindow: { true: { top: '0' }, false: { top: 'appBar' } } },
});

// It grows downwards from the top, so what opens on a card never moves a button you are about to press.
const popup = cva({
  base: {
    backgroundColor: 'bg.waiting',
    borderColor: 'border.waiting',
    borderRadius: 'bar',
    borderWidth: 'block',
    boxShadow: 'lg',
    insetInlineEnd: { base: '2', md: '4' },
    maxWidth: '620px',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    width: { base: 'calc(100% - token(spacing.4))', md: 'calc(100% - token(spacing.8))' },
    scrollPaddingTop: '16',
  },
  variants: {
    isOwnPage: {
      true: {
        maxHeight: 'min(75dvh, calc(100dvh - token(sizes.appBar) - token(spacing.6)))',
        position: 'absolute',
        top: '3',
      },

      // On a phone it leaves the top half to the page below, where the buttons of a call are.
      false: {
        maxHeight: {
          base: 'calc(50dvh - token(spacing.3))',
          md: 'min(75dvh, calc(100dvh - token(sizes.appBar) - token(spacing.6)))',
        },
        position: { base: 'fixed', md: 'absolute' },
        top: { base: '50dvh', md: '3' },
      },
    },
  },
});

const bar = css({
  position: 'sticky',
  top: '0',
  zIndex: '1',
  backgroundColor: 'bg.waiting',
  alignItems: 'center',
  display: 'flex',
  gap: '2',
  justifyContent: 'space-between',
  padding: '2.5',
  '& > a': { minWidth: '0' },
});

// Turns off every button of a card at once, the undo of one that ended too.
const held = css({ minWidth: '0', paddingInline: '10px', paddingBottom: '14px' });

// The cards that came from the thread on the page, and those that pop up above every page, one at a time.
// What you typed in a card stays while another is in front, and a card for every page stays as you change
// pages. The one in front stays there while it waits, so a newer one never lands under your finger.
export function QuestionPopup(props: QuestionPopupProps): ReactNode {
  const threads = use(PopupThreadsContext);
  const shownIDs = threads.shownIDs;
  const modules = useWebModules();
  const path = useLocation({ select: (location) => location.pathname });

  const isOverPage = (question: Question): boolean => {
    const threadID = pickAskingThreadID(question);

    return threadID !== null && (shownIDs.includes(threadID) || isAnywhere(modules, threadID));
  };

  // A page that shows a card itself doesn't draw it here, but the card stays held, so you see what became
  // of it when you come back, wherever it was answered.
  const page = useQuestionCards({ state: 'open' }, isOverPage);
  const offPage = page.cards.filter((card) => !isCardOnPage(card.question, path));
  const [poppedIDs, setPoppedIDs] = useState<ReadonlySet<string>>(new Set());
  const dismissed = useDismissedCards();
  const [frontID, setFrontID] = useState<string | null>(null);

  const cards = collectPopupCards(offPage, {
    dismissedIDs: dismissed.ids,
    poppedIDs,
    nowMs: page.nowMs,
  });

  const kept = cards.find((card) => card.question.id === frontID && card.outcome === null);
  const front = kept ?? cards[0];
  const shownID = front?.question.id ?? null;
  const nixie = useNixieClient();
  const [isPressable, setPressable] = useState(false);
  const panel = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (panel.current !== null) {
      panel.current.scrollTop = 0;
    }
  }, [shownID]);

  if (cards.some((card) => !poppedIDs.has(card.question.id))) {
    setPoppedIDs(new Set([...poppedIDs, ...cards.map((card) => card.question.id)]));
  }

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
  const frontThreadID = pickAskingThreadID(front.question);
  const isOwnPage = frontThreadID !== null && shownIDs.includes(frontThreadID);

  return (
    <div className={anchor({ isFullWindow: props.isFullWindow === true })}>
      <aside ref={panel} aria-label="Approval" className={popup({ isOwnPage })}>
        <div className={bar}>
          <PressLink
            arrow
            kind="quiet"
            label={othersCount === 0 ? 'Approvals' : `Approvals (${String(othersCount)} more)`}
            size="small"
            to="/approvals"
          />
          <Pressable
            size="small"
            kind="plain"
            label="Dismiss"
            disabled={!isPressable}
            onClick={() => {
              dismissed.dismiss(front.question.id);
            }}
          />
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
              isReadFailed={page.error !== null}
              isRedrawDue={card.isRedrawAwaited}
              onBusy={page.onBusy}
              onSettled={page.onSettled}
              outcome={card.outcome}
              question={card.question}
            />
          </fieldset>
        ))}
      </aside>
    </div>
  );
}

function isAnywhere(modules: readonly WebModule<string>[], threadID: string): boolean {
  return modules.some((module) => module.popsUpAnywhere?.(threadID) === true);
}
