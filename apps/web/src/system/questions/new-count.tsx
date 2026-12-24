import type { ReactNode, RefObject } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface NewCountProps {
  // how many new actions wait
  readonly count: number;

  // the part that holds them
  readonly partRef: RefObject<HTMLElement | null>;
}

const foot = css({
  bottom: '4',
  display: 'flex',
  insetInline: '0',
  justifyContent: 'center',
  pointerEvents: 'none',
  position: 'fixed',
  zIndex: '4',
  '& > *': { backgroundColor: 'canvas', boxShadow: 'lg', pointerEvents: 'auto' },
  '& > span': { opacity: '0' },
});

// The count can go under a press meant for it, so its place takes presses for this long after.
const HOLD_MS = 700;

// How many new actions wait at the end of the page, over its foot, with a press that takes you to them.
// It takes no room in the page, and goes while the last of them is on screen.
export function NewCount(props: NewCountProps): ReactNode {
  const nixie = useNixieClient();
  const isAtEnd = useEndOnScreen(props.partRef, props.count);
  const [held, setHeld] = useState(0);
  const isShown = props.count > 0 && !isAtEnd;
  const shownCount = isShown ? props.count : held;
  const words = formatCount(shownCount);

  if (isShown && held !== props.count) {
    setHeld(props.count);
  }

  useEffect(
    () =>
      isShown
        ? () => {}
        : nixie.startTimer(() => {
            setHeld(0);
          }, HOLD_MS),
    [nixie, isShown],
  );

  const goThere = (): void => {
    const part = props.partRef.current;

    part?.scrollIntoView({ block: 'start' });
    part?.focus({ preventScroll: true });
  };

  return (
    <div aria-live="polite" className={foot}>
      {isShown ? (
        <button className={pageStyles.button} onClick={goThere} type="button">
          {words}
        </button>
      ) : null}
      {!isShown && held > 0 ? (
        <span aria-hidden className={pageStyles.button}>
          {words}
        </span>
      ) : null}
    </div>
  );
}

// Whether the last thing in the part is on screen. count says when the part may have another last one.
function useEndOnScreen(partRef: RefObject<HTMLElement | null>, count: number): boolean {
  const [isOnScreen, setOnScreen] = useState(false);

  useEffect(() => {
    const end = partRef.current?.lastElementChild ?? null;

    if (count === 0 || end === null || typeof IntersectionObserver === 'undefined') {
      return () => {};
    }

    const observer = new IntersectionObserver((entries) => {
      setOnScreen(entries.at(-1)?.isIntersecting === true);
    });

    observer.observe(end);

    return () => {
      observer.disconnect();

      setOnScreen(false);
    };
  }, [partRef, count]);

  return isOnScreen;
}

function formatCount(count: number): string {
  return count === 1 ? '1 new action' : `${String(count)} new actions`;
}
