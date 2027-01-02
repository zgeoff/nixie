import { Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode, RefObject } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

export interface ConversationScrollerProps {
  readonly children: ReactNode;

  readonly arrivals: number;

  readonly sends: number;

  readonly startKey?: string | undefined;

  readonly onEarlierWanted?: ((isWanted: boolean) => void) | undefined;

  readonly anchor?: string | undefined;
}

interface StartPosition {
  readonly element: Element;
  readonly top: number;
}

export function ConversationScroller(props: ConversationScrollerProps): ReactNode {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [showsJump, setShowsJump] = useState(false);
  const isFollowing = useRef(true);
  const lastStart = useRef<StartPosition | null>(null);
  const reachedAnchor = useRef<string | undefined>(undefined);
  const jumpRef = useRef<HTMLDivElement>(null);
  const onEarlierWanted = props.onEarlierWanted;

  const updateJump = (isShown: boolean): void => {
    // The button leaves the page, and would take the focus of the person who pressed it along.
    if (!isShown && jumpRef.current?.contains(document.activeElement) === true) {
      scrollerRef.current?.focus({ preventScroll: true });
    }

    setShowsJump(isShown);
  };

  useLayoutEffect(() => {
    isFollowing.current = true;

    setShowsJump(false);
  }, [props.sends]);

  // Records that arrive before the first one shown push the view down, so the view keeps the
  // record it was on. The view's own top then stays clear of the start of the thread only when the
  // thread has no more to load.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    if (scroller !== null && !isFollowing.current) {
      // A browser with scroll anchoring moves the view by the same distance itself, as soon as anything
      // here reads a position, and would move it twice.
      scroller.style.overflowAnchor = 'none';

      const start = lastStart.current;

      if (start !== null && scroller.contains(start.element)) {
        scroller.scrollTop += readTop(scroller, start.element) - start.top;
      }

      scroller.style.overflowAnchor = '';
    }
  }, [props.startKey]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    if (scroller !== null && isFollowing.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }

    if (scroller !== null) {
      lastStart.current = isFollowing.current ? null : readStart(scroller);
      lastHeight.current = scroller.scrollHeight;
      onEarlierWanted?.(isNearStart(scroller));
    }
  }, [onEarlierWanted, props.arrivals, props.sends, props.startKey]);

  useLayoutEffect(() => {
    const target =
      props.anchor === undefined || props.anchor === reachedAnchor.current
        ? null
        : (scrollerRef.current?.querySelector(`#${CSS.escape(props.anchor)}`) ?? null);

    if (target !== null) {
      reachedAnchor.current = props.anchor;
      isFollowing.current = false;

      target.scrollIntoView({ block: 'center' });
    }
  }, [props.anchor, props.arrivals, props.startKey]);

  const lastHeight = useFollowOnResize(scrollerRef, isFollowing, lastStart, onEarlierWanted);

  return (
    <div className={css({ flex: '1', minHeight: '0', position: 'relative' })}>
      <div
        className={css({
          height: 'full',
          minWidth: '0',
          overflowY: 'auto',
          position: 'relative',
          scrollbarWidth: 'thin',
          _focusVisible: { outlineOffset: '-3px' },
        })}
        onScroll={(event) => {
          // A scroll from the last jump can arrive after pictures grew the list, before
          // ResizeObserver has moved the view to its new end.
          const view = event.currentTarget;
          const previousEnd = lastHeight.current - view.clientHeight;

          isFollowing.current =
            isNearEnd(view) ||
            (isFollowing.current &&
              lastHeight.current > 0 &&
              view.scrollHeight > lastHeight.current &&
              view.scrollTop >= previousEnd - 1);

          updateJump(!isFollowing.current);

          lastHeight.current = view.scrollHeight;
          lastStart.current = isFollowing.current ? null : readStart(view);
          onEarlierWanted?.(isNearStart(view));
        }}
        ref={scrollerRef}
        tabIndex={-1}
      >
        {props.children}
      </div>
      {showsJump ? (
        <div
          className={css({
            position: 'absolute',
            bottom: '2',
            insetInline: '0',
            marginInline: 'auto',
            width: 'fit-content',
          })}
          ref={jumpRef}
        >
          <Pressable
            kind="sky"
            size="small"
            label="Back to latest"
            onClick={() => {
              const view = scrollerRef.current;

              if (view !== null) {
                isFollowing.current = true;
                view.scrollTop = view.scrollHeight;

                updateJump(false);
              }
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function readTop(scroller: HTMLElement, element: Element): number {
  return (
    element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
  );
}

function readStart(scroller: HTMLElement): StartPosition | null {
  const messages = scroller.querySelectorAll('li[id^="message-"]');
  const top = scroller.getBoundingClientRect().top;
  let low = 0;
  let high = messages.length;

  // A reader can scroll well past the first message while an earlier page is on its way.
  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if (messages.item(middle).getBoundingClientRect().bottom <= top) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  const element = messages[low];

  return element === undefined ? null : { element, top: readTop(scroller, element) };
}

const nearStart = 200;

interface ScrollPosition {
  readonly clientHeight: number;
  readonly scrollHeight: number;
  readonly scrollTop: number;
}

function isNearStart(element: ScrollPosition): boolean {
  return element.scrollTop <= nearStart;
}

function useFollowOnResize(
  scrollerRef: RefObject<HTMLDivElement | null>,
  isFollowing: RefObject<boolean>,
  lastStart: RefObject<StartPosition | null>,
  onEarlierWanted: ((isWanted: boolean) => void) | undefined,
): RefObject<number> {
  const lastHeight = useRef(0);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    const observer = new ResizeObserver(() => {
      if (scroller === null) {
        return;
      }

      if (isFollowing.current) {
        scroller.scrollTop = scroller.scrollHeight;
      }

      lastStart.current = isFollowing.current ? null : readStart(scroller);
      lastHeight.current = scroller.scrollHeight;
      onEarlierWanted?.(isNearStart(scroller));
    });

    if (scroller !== null) {
      // The list grows without the scroller's own box changing, so the observer watches the list.
      observer.observe(scroller);

      for (const child of scroller.children) {
        observer.observe(child);
      }
    }

    return () => {
      observer.disconnect();
    };
  }, [isFollowing, lastStart, onEarlierWanted, scrollerRef]);

  return lastHeight;
}

const nearEnd = 48;

function isNearEnd(element: ScrollPosition): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= nearEnd;
}
