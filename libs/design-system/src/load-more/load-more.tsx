import type { ReactNode } from 'react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Pressable } from '../pressable/pressable.tsx';
import { css } from '../styled-system/css';

interface LoadMoreProps {
  readonly label: string;
  readonly isLoading: boolean;
  readonly failure?: string | undefined;
  readonly loadsOnScroll?: boolean;
  readonly onLoad: () => void;
}

// The end of a list that holds more. It asks for the next page alone, on a press or once it scrolls
// into view. After a failure it waits for a press, which asks for the page that failed.
export function LoadMore(props: LoadMoreProps): ReactNode {
  const ref = useRef<HTMLDivElement>(null);
  const [isSeen, setIsSeen] = useState(false);
  const loadsOnScroll = props.loadsOnScroll === true;
  const isDue = loadsOnScroll && isSeen && !props.isLoading && props.failure === undefined;

  const load = useEffectEvent(() => {
    props.onLoad();
  });

  useEffect(() => {
    const element = ref.current;

    if (!loadsOnScroll || element === null) {
      return () => {};
    }

    const observer = new IntersectionObserver((entries) => {
      setIsSeen(entries.at(-1)?.isIntersecting === true);
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [loadsOnScroll]);

  useEffect(() => {
    if (isDue) {
      load();
    }
  }, [isDue]);

  return (
    <div
      className={css({
        alignItems: 'flex-start',
        display: 'flex',
        flexDirection: 'column',
        gap: '2',
      })}
      ref={ref}
    >
      {props.failure !== undefined && (
        <p className={css({ textStyle: 'reason' })} role="alert">
          {props.failure}
        </p>
      )}
      <Pressable
        aria-busy={props.isLoading}
        aria-disabled={props.isLoading}
        kind="plain"
        label={props.label}
        onClick={() => {
          // It stays a button while it loads, so a person who pressed it keeps their place.
          if (!props.isLoading) {
            props.onLoad();
          }
        }}
        size="medium"
      />
    </div>
  );
}
