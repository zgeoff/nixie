import type { ReactNode, RefObject } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { toMessageAnchor } from './to-message-anchor.ts';

export interface ConversationScrollerProps {
  readonly children: ReactNode;

  readonly arrivals: number;

  readonly sends: number;

  // the first message shown
  readonly startKey?: string | undefined;

  readonly onEarlierWanted?: ((isWanted: boolean) => void) | undefined;

  // the element to open at, once the list holds it
  readonly anchor?: string | undefined;
}

// How far the first message shown stands from the top of the thread, wherever the view is.
interface StartPosition {
  readonly key: string;
  readonly top: number;
}

export function ConversationScroller(props: ConversationScrollerProps): ReactNode {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  const lastStart = useRef<StartPosition | null>(null);
  const reachedAnchor = useRef<string | undefined>(undefined);
  const onEarlierWanted = props.onEarlierWanted;

  useLayoutEffect(() => {
    isFollowing.current = true;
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

      const start = readStart(scroller, lastStart.current?.key);

      if (start !== null && lastStart.current !== null) {
        scroller.scrollTop += start.top - lastStart.current.top;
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
      lastStart.current = readStart(scroller, props.startKey);
      onEarlierWanted?.(isNearStart(scroller));
    }
  }, [onEarlierWanted, props.arrivals, props.sends, props.startKey]);

  // The view goes to a linked message once, and from there on scrolls as you do.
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

  useFollowOnResize(scrollerRef, isFollowing, lastStart, onEarlierWanted);

  return (
    <div
      className={css({ flex: '1', minWidth: '0', overflowY: 'auto' })}
      onScroll={(event) => {
        isFollowing.current = isNearEnd(event.currentTarget);
        lastStart.current = readStart(event.currentTarget, lastStart.current?.key);
        onEarlierWanted?.(isNearStart(event.currentTarget));
      }}
      ref={scrollerRef}
    >
      {props.children}
    </div>
  );
}

function readStart(scroller: HTMLElement, key: string | undefined): StartPosition | null {
  const element =
    key === undefined ? null : scroller.querySelector(`#${CSS.escape(toMessageAnchor(key))}`);

  if (key === undefined || element === null) {
    return null;
  }

  return {
    key,
    top:
      element.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop,
  };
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
): void {
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;

    const observer = new ResizeObserver(() => {
      if (scroller === null) {
        return;
      }

      if (isFollowing.current) {
        scroller.scrollTop = scroller.scrollHeight;
      }

      lastStart.current = readStart(scroller, lastStart.current?.key);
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
}

const nearEnd = 48;

function isNearEnd(element: ScrollPosition): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= nearEnd;
}
