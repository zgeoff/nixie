import type { ReactNode, RefObject } from 'react';
import { useEffect, useState } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../shell/page-styles.ts';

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
  '& > button': { backgroundColor: 'canvas', boxShadow: 'lg', pointerEvents: 'auto' },
});

// How many new actions wait at the end of the page, over its foot, with a press that takes you to them.
// It takes no room in the page, and goes while the last of them is on screen.
export function NewCount(props: NewCountProps): ReactNode {
  const isAtEnd = useEndOnScreen(props.partRef, props.count);

  const goThere = (): void => {
    const part = props.partRef.current;

    part?.scrollIntoView({ block: 'start' });
    part?.focus({ preventScroll: true });
  };

  return (
    <div aria-live="polite" className={foot}>
      {props.count === 0 || isAtEnd ? null : (
        <button className={pageStyles.button} onClick={goThere} type="button">
          {props.count === 1 ? '1 new action' : `${String(props.count)} new actions`}
        </button>
      )}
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
