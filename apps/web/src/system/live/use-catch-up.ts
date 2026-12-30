import { notifyManager } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import type { OperationName } from '../types.ts';
import type { CatchUp } from './catch-up-context.ts';
import type { LiveFeed } from './create-live-feed.ts';

// What the page's buttons wait for, from the feed's late reads and the buttons on the page.
export function useCatchUp(feed: LiveFeed): CatchUp {
  const [late, setLate] = useState(() => feed.collectLateOperations());
  const [waited, setWaited] = useState<readonly OperationName[]>([]);

  // The mark is drawn before the browser freezes the page, so the first frame that shows has it. It
  // goes only after what the reads brought is drawn, so no button turns on over an old state.
  useEffect(
    () =>
      feed.subscribeToLateOperations((isGuarding) => {
        const pending = feed.collectLateOperations();

        if (pending === 'all' || isGuarding) {
          flushSync(() => {
            setLate(pending);
          });
        } else {
          notifyManager.schedule(() => {
            setLate(feed.collectLateOperations());
          });
        }
      }),
    [feed],
  );

  const addWait = useCallback((operation: OperationName) => {
    setWaited((current) => [...current, operation]);

    return () => {
      setWaited((current) => {
        const next = [...current];

        next.splice(current.indexOf(operation), 1);

        return next;
      });
    };
  }, []);

  const isWaiting = late === 'all' || late.some((operation) => waited.includes(operation));

  return useMemo(() => ({ late, addWait, isWaiting }), [addWait, isWaiting, late]);
}
